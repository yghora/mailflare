import { cookies } from "next/headers";
import { SESSION_COOKIE, getSessionTokenFromRequestHeaders, getUserFromSession } from "@/lib/auth/session";
import { hasValidSessionMutationOrigin } from "./origin";
import { UnauthorizedError } from "./unauthorized";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function getCurrentUser(env: CloudflareEnv, request?: Request) {
	// Web sessions authenticate exclusively via the httpOnly `ep_session` cookie (never Bearer tokens),
	// so every state-changing request must prove same-origin. API keys and device/JMAP keys use
	// `authenticateApiRequest` / `authenticateApiKey` instead of `getCurrentUser`.
	if (request && MUTATING_METHODS.has(request.method.toUpperCase()) && !hasValidSessionMutationOrigin(request)) return null;

	let token = request ? getSessionTokenFromRequestHeaders(request) : undefined;
	if (!token) {
		try {
			const jar = await cookies();
			token = jar.get(SESSION_COOKIE)?.value;
		} catch {
			// Outside Next.js request context (e.g. unit tests passing a Request without cookies())
		}
	}
	const user = await getUserFromSession(env, token);
	return user?.disabled || user?.deletedAt ? null : user;
}

export async function requireUser(env: CloudflareEnv, request?: Request) {
	const user = await getCurrentUser(env, request);
	if (!user) throw new UnauthorizedError();
	return user;
}
