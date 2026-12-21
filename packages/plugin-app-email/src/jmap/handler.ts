import { getDb } from "@mailflare/plugin-sdk/host/db";
import { authenticateApiRequest, hasScope } from "@mailflare/plugin-sdk/host/lib/api/key-auth";
import { allowAppPasswordGuess, basicPassword } from "@mailflare/plugin-sdk/host/lib/auth/app-passwords";
import { RequestBodyTooLargeError } from "@mailflare/plugin-sdk/host/lib/http/errors";
import { readJsonBody, readRawBody } from "@mailflare/plugin-sdk/host/lib/http/request";
import { LIMITS } from "./constants";
import { corsHeaders, JmapError, problemResponse } from "./errors";
import { readBlob, storeUpload } from "./blobs";
import { parsePingSeconds, tryDecodeURIComponent } from "./request-utils";
import { processRequest, sessionState, validateRequest } from "./processor";
import { buildSession, jmapOrigin } from "./session";
import { getEmailState, getMailboxState } from "./state";
import type { JmapContext } from "./types";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders() };
const MAX_EVENTSOURCE_STREAMS_PER_USER = 4;
const MAX_EVENTSOURCE_LIFETIME_MS = 5 * 60 * 1000;
const activeEventSourceStreams = new Map<string, number>();

async function allowJmapRequest(env: CloudflareEnv, userId: string): Promise<boolean> {
	const limiter = env.JMAP_RATE_LIMIT ?? env.DAV_RATE_LIMIT;
	if (!limiter) return true;
	try {
		return (await limiter.limit({ key: `jmap:${userId}` })).success;
	} catch {
		return true;
	}
}

/**
 * Entry point for every /jmap/* path and /.well-known/jmap. Returns null for
 * paths it does not own so the caller can fall through.
 */
export async function handleJmapRequest(request: Request, env: CloudflareEnv): Promise<Response | null> {
	const url = new URL(request.url);
	let path = url.pathname;

	if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });
	if (path === "/.well-known/jmap") {
		// Answer in place when credentials are present: iOS (CFNetwork) drops the Authorization header when
		// following a redirect, so a 301 to /jmap/session reaches us unauthenticated and the client sees 401.
		// Clients that were handed this URL as their server address may also POST API requests to it.
		const hasCredentials = !!request.headers.get("Authorization");
		if (request.method === "GET" && !hasCredentials) return Response.redirect(`${url.origin}/jmap/session`, 301);
		path = request.method === "POST" ? "/jmap/api" : "/jmap/session";
	}
	if (!path.startsWith("/jmap/")) return null;

	// Both Basic and Bearer carry secrets accepted by `authenticateApiRequest`: any uncached key spends
	// the guess budget so brute-forcing app passwords via Bearer cannot bypass `DEVICE_LOGIN_RATE_LIMIT`.
	// Cached valid credentials bypass the limiter at zero cost for real JMAP/mobile clients.
	const authHeader = request.headers.get("Authorization") ?? "";
	const basic = basicPassword(request);
	const bearer = /^bearer\s+/i.test(authHeader) ? authHeader.slice(7).trim() || null : null;
	const candidateSecret = basic ?? bearer;
	if (candidateSecret !== null) {
		if (!(await allowAppPasswordGuess(env, request, candidateSecret))) return new Response(JSON.stringify({ error: "Too many attempts" }), { status: 429, headers: { ...JSON_HEADERS, "Retry-After": "60" } });
	}
	const auth = await authenticateApiRequest(env, request, "jmap");
	if (!auth) {
		return new Response(JSON.stringify({ error: "Unauthorized" }), {
			status: 401,
			headers: { ...JSON_HEADERS, "WWW-Authenticate": 'Basic realm="Mailflare JMAP", Bearer' },
		});
	}
	if (!hasScope(auth.scopes, "jmap")) {
		return new Response(JSON.stringify({ error: "This API key does not have the jmap scope" }), { status: 403, headers: JSON_HEADERS });
	}
	if (!(await allowJmapRequest(env, auth.userId))) {
		return new Response(JSON.stringify({ error: "Too many JMAP requests" }), { status: 429, headers: { ...JSON_HEADERS, "Retry-After": "60" } });
	}
	const ctx: JmapContext = { env, db: getDb(env), auth, accountId: auth.userId, origin: jmapOrigin(env, request), createdIds: {} };

	if (path === "/jmap/session" && request.method === "GET") {
		return new Response(JSON.stringify(buildSession(ctx, await sessionState(ctx))), { headers: JSON_HEADERS });
	}

	if (path === "/jmap/api" && request.method === "POST") {
		let body: unknown;
		try {
			body = await readJsonBody(request, LIMITS.maxSizeRequest);
		} catch (error) {
			if (error instanceof RequestBodyTooLargeError) {
				return problemResponse("limit", 413, "Request too large", { limit: "maxSizeRequest" });
			}
			return problemResponse("notJSON", 400, "Body is not valid JSON");
		}
		try {
			const response = await processRequest(ctx, validateRequest(body));
			return new Response(JSON.stringify(response), { headers: JSON_HEADERS });
		} catch (error) {
			if (error instanceof JmapError) return problemResponse(error.type, 400, error.message, error.extra);
			throw error;
		}
	}

	const download = path.match(/^\/jmap\/download\/([^/]+)\/([^/]+)\/(.*)$/);
	if (download && request.method === "GET") {
		const [, accountId, blobId, rawName] = download;
		const decodedAccountId = tryDecodeURIComponent(accountId);
		const decodedBlobId = tryDecodeURIComponent(blobId);
		const decodedName = tryDecodeURIComponent(rawName);
		if (decodedAccountId === null || decodedBlobId === null || decodedName === null) return new Response("Bad request", { status: 400, headers: corsHeaders() });
		if (decodedAccountId !== ctx.accountId) return new Response("Not found", { status: 404, headers: corsHeaders() });
		const blob = await readBlob(ctx, decodedBlobId);
		if (!blob) return new Response("Not found", { status: 404, headers: corsHeaders() });
		const name = decodedName || blob.name || "blob";
		const type = url.searchParams.get("type") || blob.type;
		return new Response(blob.body, {
			headers: {
				"Content-Type": type,
				"Content-Length": String(blob.size),
				"Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
				"Cache-Control": "private, max-age=3600",
				"Content-Security-Policy": "default-src 'none'; sandbox",
				"X-Content-Type-Options": "nosniff",
				...corsHeaders(),
			},
		});
	}

	const upload = path.match(/^\/jmap\/upload\/([^/]+)$/);
	if (upload && request.method === "POST") {
		const uploadAccountId = tryDecodeURIComponent(upload[1]);
		if (uploadAccountId !== ctx.accountId) return problemResponse("accountNotFound", 404, "Unknown account");
		const type = request.headers.get("content-type") || "application/octet-stream";
		const disposition = request.headers.get("content-disposition") ?? "";
		const name = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1] ?? null;
		let buffer: ArrayBuffer;
		try {
			buffer = await readRawBody(request, LIMITS.maxSizeUpload);
		} catch (error) {
			if (error instanceof RequestBodyTooLargeError) {
				return problemResponse("limit", 413, "Upload too large", { limit: "maxSizeUpload" });
			}
			return problemResponse("invalidArguments", 400, "Could not read upload body");
		}
		const stored = await storeUpload(ctx, buffer, type, name ? (tryDecodeURIComponent(name) ?? name) : null);
		if (stored === "overQuota") return problemResponse("overQuota", 413, "Storage quota exceeded");
		if (!stored) return problemResponse("limit", 413, "Upload too large", { limit: "maxSizeUpload" });
		return new Response(JSON.stringify(stored), { status: 201, headers: JSON_HEADERS });
	}

	if (path === "/jmap/eventsource" && request.method === "GET") {
		return eventSource(ctx, url);
	}

	return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: JSON_HEADERS });
}

/**
 * Server-sent events. Mailflare has no per-account change log, so the stream
 * sends the current states on connect and again whenever they move, polling
 * every `ping` seconds (default 30, minimum 10) up to a bounded stream lifetime
 * so standard EventSource clients reconnect cleanly without creating zombie loops.
 */
function eventSource(ctx: JmapContext, url: URL): Response {
	const currentCount = activeEventSourceStreams.get(ctx.accountId) ?? 0;
	if (currentCount >= MAX_EVENTSOURCE_STREAMS_PER_USER) {
		return new Response(JSON.stringify({ error: "Too many active JMAP event streams" }), { status: 429, headers: { ...JSON_HEADERS, "Retry-After": "30" } });
	}
	activeEventSourceStreams.set(ctx.accountId, currentCount + 1);

	const ping = parsePingSeconds(url.searchParams.get("ping"));
	const closeAfter = url.searchParams.get("closeafter") === "state";
	const encoder = new TextEncoder();
	const expiresAt = Date.now() + MAX_EVENTSOURCE_LIFETIME_MS;
	let last = "";
	let timer: ReturnType<typeof setTimeout> | null = null;
	let stopped = false;
	let released = false;

	const releaseSlot = () => {
		if (released) return;
		released = true;
		const remaining = (activeEventSourceStreams.get(ctx.accountId) ?? 1) - 1;
		if (remaining <= 0) activeEventSourceStreams.delete(ctx.accountId);
		else activeEventSourceStreams.set(ctx.accountId, remaining);
	};

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const finish = () => {
				if (stopped) return;
				stopped = true;
				if (timer) clearTimeout(timer);
				releaseSlot();
				try { controller.close(); } catch { /* stream already closed */ }
			};
			const emit = async () => {
				if (stopped) return;
				const email = await getEmailState(ctx);
				const mailbox = await getMailboxState(ctx, email);
				if (stopped) return;
				const state = `${mailbox}|${email}`;
				if (state === last) {
					controller.enqueue(encoder.encode(`event: ping\ndata: {"interval": ${ping}}\n\n`));
				} else {
					last = state;
					const changed = { [ctx.accountId]: { Mailbox: mailbox, Email: email, Thread: email } };
					controller.enqueue(encoder.encode(`event: state\ndata: ${JSON.stringify({ "@type": "StateChange", changed })}\n\n`));
					if (closeAfter) {
						finish();
						return;
					}
				}
				if (Date.now() >= expiresAt) {
					finish();
					return;
				}
				if (!stopped) timer = setTimeout(() => void emit().catch(() => finish()), ping * 1000);
			};
			await emit().catch(() => finish());
		},
		cancel() {
			stopped = true;
			if (timer) clearTimeout(timer);
			releaseSlot();
		},
	});
	return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", ...corsHeaders() } });
}
