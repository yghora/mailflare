import { getClientIp } from "./client-ip";

/**
 * Key rate limits by the resolved client IP. Without a per-client key every
 * visitor lands in one shared "unknown" bucket and scanners can lock out
 * legitimate logins; trusting raw forwarding headers here would be worse —
 * a client could rotate them to leave the bucket entirely.
 */
function clientRateLimitKey(request: Request): string {
	return getClientIp(request) ?? "unknown";
}

/**
 * Mobile sign-ins have their own, stricter budget (they skip Turnstile).
 * Fails closed in production if the rate-limit binding is missing or errors.
 */
export async function allowDeviceLoginAttempt(env: CloudflareEnv, request: Request): Promise<boolean> {
	const failOpen = process.env.NODE_ENV !== "production";
	const limiter = env.DEVICE_LOGIN_RATE_LIMIT ?? env.LOGIN_RATE_LIMIT;
	if (!limiter) {
		if (!failOpen) console.warn("Device login refused: rate limiter is not bound");
		return failOpen;
	}
	try {
		return (await limiter.limit({ key: `device:${clientRateLimitKey(request)}` })).success;
	} catch (error) {
		console.warn("Device login rate limiter unavailable", error);
		return failOpen;
	}
}

/**
 * Public booking submissions send mail from the host's address, so they get a per-client budget of their own.
 * Unlike sign-in, this fails closed: with no limiter bound, or one that errors, nobody can trigger that mail.
 */
export async function allowBookingAttempt(env: CloudflareEnv, request: Request): Promise<boolean> {
	if (!env.LOGIN_RATE_LIMIT) {
		console.warn("Booking refused: LOGIN_RATE_LIMIT is not bound");
		return false;
	}
	try {
		return (await env.LOGIN_RATE_LIMIT.limit({ key: `booking:${clientRateLimitKey(request)}` })).success;
	} catch (error) {
		console.warn("Booking rate limiter unavailable", error);
		return false;
	}
}

export async function allowLoginAttempt(env: CloudflareEnv, request: Request): Promise<boolean> {
	if (!env.LOGIN_RATE_LIMIT) return true;
	try {
		const outcome = await env.LOGIN_RATE_LIMIT.limit({ key: clientRateLimitKey(request) });
		return outcome.success;
	} catch (error) {
		console.warn("Login rate limiter unavailable", error);
		return true;
	}
}

/**
 * Distributed Cloudflare Rate Limiting for public endpoints (shared Drive downloads,
 * public booking pages, public plugin routes like calls-cloudflare/join).
 * When `strict` is true, uses LOGIN_RATE_LIMIT (20/60s) and fails closed in production.
 */
export async function allowPublicEndpointRequest(
	env: CloudflareEnv,
	request: Request,
	scope: string,
	strict = false,
): Promise<boolean> {
	const limiter = strict
		? (env.LOGIN_RATE_LIMIT ?? env.PUBLIC_RATE_LIMIT)
		: (env.PUBLIC_RATE_LIMIT ?? env.LOGIN_RATE_LIMIT);
	if (!limiter) {
		if (strict && process.env.NODE_ENV === "production") {
			console.warn(`Public endpoint refused (${scope}): rate limiter is not bound`);
			return false;
		}
		return true;
	}
	try {
		return (await limiter.limit({ key: `${scope}:${clientRateLimitKey(request)}` })).success;
	} catch (error) {
		console.warn(`Public endpoint rate limiter unavailable (${scope})`, error);
		return !(strict && process.env.NODE_ENV === "production");
	}
}
