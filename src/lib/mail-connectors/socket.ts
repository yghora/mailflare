import type { MailSocket, MailSocketOptions } from "@mailflare/plugin-sdk/mail";
import { isOffWorkers } from "@/lib/runtime";
import { isForbiddenHostname, isPublicAddress } from "@/lib/remote-images/fetch";
import { assertResolvesPublic } from "@/lib/security/public-url";

const CONNECT_TIMEOUT_MS = 15_000;

/** Validates that a mail server target is a public host and resolves exclusively to public IPs. */
export async function assertSafeMailSocketHost(hostname: string): Promise<void> {
	const value = hostname.trim().toLowerCase().replace(/\.$/, "");
	if (!value || value.length > 253) throw new Error("Mail server host is not allowed");
	const address = value.replace(/^\[(.*)\]$/, "$1");
	const isNumeric = /^(?:0x[0-9a-f]*|\d+)(?:\.(?:0x[0-9a-f]*|\d+))*$/.test(address);
	if (address.includes(":") || isNumeric) {
		const isDottedQuad = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(address);
		if ((!address.includes(":") && !isDottedQuad) || !isPublicAddress(address)) {
			throw new Error("Mail server host is not allowed");
		}
		return;
	}
	if (!value.includes(".") || isForbiddenHostname(value)) {
		throw new Error("Mail server host is not allowed");
	}
	try {
		await assertResolvesPublic(value);
	} catch {
		throw new Error("Mail server host is not allowed");
	}
}

type WorkerSocket = {
	readable: ReadableStream<Uint8Array>;
	writable: WritableStream<Uint8Array>;
	opened: Promise<unknown>;
	close(): Promise<void>;
	startTls(): WorkerSocket;
};

/** Loaded by name so no bundler follows it: `cloudflare:sockets` exists only on Workers, `node:*` only on Node. */
const load = (name: string): Promise<unknown> => import(/* webpackIgnore: true */ /* @vite-ignore */ name);

function wrapWorker(socket: WorkerSocket): MailSocket {
	return {
		readable: socket.readable,
		writable: socket.writable,
		startTls: () => wrapWorker(socket.startTls()),
		close: async () => {
			try {
				await socket.close();
			} catch {
				// Already closed by the server.
			}
		},
	};
}

async function openWorkerSocket(options: MailSocketOptions): Promise<MailSocket> {
	await assertSafeMailSocketHost(options.hostname);
	const { connect } = (await load("cloudflare:sockets")) as { connect: (address: { hostname: string; port: number }, options: { secureTransport: "on" | "off" | "starttls"; allowHalfOpen: boolean }) => WorkerSocket };
	try {
		const socket = connect({ hostname: options.hostname, port: options.port }, { secureTransport: options.tls, allowHalfOpen: false });
		await socket.opened;
		return wrapWorker(socket);
	} catch (error) {
		console.warn("Mail worker socket connect failed", { host: options.hostname, port: options.port, error });
		throw new Error("Could not connect to the mail server");
	}
}

type NodeSocket = {
	once(event: string, listener: (...args: unknown[]) => void): NodeSocket;
	setTimeout(ms: number): NodeSocket;
	destroy(): void;
	end(): void;
};

type DnsLookupEntry = { address: string; family: number };
type DnsModule = {
	lookup(
		hostname: string,
		options: { all: true; verbatim?: boolean },
		callback: (err: Error | null, addresses: DnsLookupEntry[]) => void,
	): void;
};

function wrapNode(socket: NodeSocket, hostname: string, tls: { connect(options: object): NodeSocket }, streams: { Readable: { toWeb(socket: unknown): unknown }; Writable: { toWeb(socket: unknown): unknown } }): MailSocket {
	return {
		readable: streams.Readable.toWeb(socket) as ReadableStream<Uint8Array>,
		writable: streams.Writable.toWeb(socket) as WritableStream<Uint8Array>,
		startTls: () => wrapNode(tls.connect({ socket, servername: hostname }), hostname, tls, streams),
		close: async () => {
			socket.destroy();
		},
	};
}

async function openNodeSocket(options: MailSocketOptions): Promise<MailSocket> {
	await assertSafeMailSocketHost(options.hostname);
	const [net, tls, streams, dns] = (await Promise.all([load("node:net"), load("node:tls"), load("node:stream"), load("node:dns")])) as [
		{ connect(options: object): NodeSocket },
		{ connect(options: object): NodeSocket },
		{ Readable: { toWeb(socket: unknown): unknown }; Writable: { toWeb(socket: unknown): unknown } },
		DnsModule,
	];
	// Filter DNS resolution at socket-connect time so DNS rebinding cannot pivot to private/loopback IPs.
	const safeLookup = (
		host: string,
		_opts: unknown,
		cb: (err: Error | null, address?: string | DnsLookupEntry[], family?: number) => void,
	) => {
		dns.lookup(host, { all: true }, (err, addresses) => {
			if (err || !addresses?.length) {
				cb(new Error("Mail server host could not be resolved"));
				return;
			}
			if (addresses.some((entry) => !isPublicAddress(entry.address))) {
				cb(new Error("Mail server host is not allowed"));
				return;
			}
			const wantsAll = typeof _opts === "object" && _opts !== null && (_opts as { all?: boolean }).all === true;
			if (wantsAll) {
				cb(null, addresses);
			} else {
				cb(null, addresses[0].address, addresses[0].family);
			}
		});
	};
	const secure = options.tls === "on";
	const socket = (secure ? tls : net).connect({
		host: options.hostname,
		port: options.port,
		lookup: safeLookup,
		...(secure ? { servername: options.hostname } : {}),
	});
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			socket.destroy();
			reject(new Error("Connection to the mail server timed out"));
		}, CONNECT_TIMEOUT_MS);
		socket.once(secure ? "secureConnect" : "connect", () => {
			clearTimeout(timer);
			resolve();
		});
		socket.once("error", (error) => {
			clearTimeout(timer);
			console.warn("Mail node socket connect failed", { host: options.hostname, port: options.port, error });
			reject(new Error("Could not connect to the mail server"));
		});
	});
	return wrapNode(socket, options.hostname, tls, streams);
}

/** A TCP connection for a mail connector: the Worker's own sockets, or Node's when self-hosted or on Vercel. */
export function openMailSocket(env: Pick<CloudflareEnv, "MAILFLARE_RUNTIME">, options: MailSocketOptions): Promise<MailSocket> {
	return isOffWorkers(env) ? openNodeSocket(options) : openWorkerSocket(options);
}
