import type { NextResponse } from "next/server";

export const TRUSTED_DEVICE_COOKIE = "ep_trusted_device";
export const TRUSTED_DEVICE_DAYS = 30;
const TRUSTED_DEVICE_MAX_AGE = 60 * 60 * 24 * TRUSTED_DEVICE_DAYS;
const MAX_TRUSTED_USERS = 5;
const ENTRY_SEPARATOR = "~";
const TOKEN_VERSION = "v1";

export type TrustedDeviceUser = {
	id: string;
	securityVersion: number;
	totpConfirmedAt: Date | null;
};

type TrustedPayload = {
	/** User ID. */
	u: string;
	/** User securityVersion — bumps on password, passkey, or sensitive security changes. */
	v: number;
	/** Unix seconds of totpConfirmedAt — changes if TOTP is disabled and re-enrolled. */
	t: number;
	/** Expiration unix timestamp in seconds. */
	e: number;
};

/**
 * Primary secret used to sign newly issued trusted-device cookies.
 * Dedicated MAILFLARE_ENCRYPTION_KEY is preferred so cookies are decoupled from CF_TOKEN.
 */
function trustedDeviceSecret(env: CloudflareEnv): string | null {
	return (
		env.MAILFLARE_ENCRYPTION_KEY ||
		env.CF_TOKEN ||
		env.CF_API_KEY ||
		env.INBOUND_WEBHOOK_SECRET ||
		null
	);
}

/**
 * Candidate secrets accepted when verifying existing cookies so migrating from CF_TOKEN
 * to a dedicated MAILFLARE_ENCRYPTION_KEY never invalidates live 30-day trusted devices.
 */
function trustedDeviceVerificationSecrets(env: CloudflareEnv): string[] {
	const candidates = [
		env.MAILFLARE_ENCRYPTION_KEY,
		env.CF_TOKEN,
		env.CF_API_KEY,
		env.INBOUND_WEBHOOK_SECRET,
	].filter((value): value is string => typeof value === "string" && value.length > 0);
	return Array.from(new Set(candidates));
}

function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array | null {
	try {
		const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
		const binary = atob(padded);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes;
	} catch {
		return null;
	}
}

function timingSafeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i += 1) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

async function signPayload(secret: string, encodedPayload: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(`overmail-trusted-device-v1\n${secret}`),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encodedPayload));
	return toBase64Url(new Uint8Array(mac));
}

function totpStamp(user: TrustedDeviceUser): number {
	return user.totpConfirmedAt ? Math.floor(user.totpConfirmedAt.getTime() / 1000) : 0;
}

function readCookieFromRequest(request: Request, name: string): string | undefined {
	const header = request.headers.get("cookie");
	if (!header) return undefined;
	const parts = header.split(";");
	for (const part of parts) {
		const eqIndex = part.indexOf("=");
		if (eqIndex === -1) continue;
		const key = part.slice(0, eqIndex).trim();
		if (key !== name) continue;
		const rawValue = part.slice(eqIndex + 1).trim();
		try {
			return decodeURIComponent(rawValue);
		} catch {
			return rawValue;
		}
	}
	return undefined;
}

async function verifyEntry(secret: string, entry: string, nowSeconds: number): Promise<TrustedPayload | null> {
	const parts = entry.split(".");
	if (parts.length !== 3) return null;
	const [version, encodedPayload, sig] = parts;
	if (version !== TOKEN_VERSION || !encodedPayload || !sig) return null;

	const expectedSig = await signPayload(secret, encodedPayload);
	if (!timingSafeEqual(sig, expectedSig)) return null;

	const decodedBytes = fromBase64Url(encodedPayload);
	if (!decodedBytes) return null;

	try {
		const payload = JSON.parse(new TextDecoder().decode(decodedBytes)) as Partial<TrustedPayload>;
		if (
			typeof payload.u !== "string" ||
			typeof payload.v !== "number" ||
			typeof payload.t !== "number" ||
			typeof payload.e !== "number"
		) {
			return null;
		}
		if (payload.e <= nowSeconds) return null;
		return payload as TrustedPayload;
	} catch {
		return null;
	}
}

async function createEntry(secret: string, user: TrustedDeviceUser, nowSeconds: number): Promise<string> {
	const payload: TrustedPayload = {
		u: user.id,
		v: user.securityVersion,
		t: totpStamp(user),
		e: nowSeconds + TRUSTED_DEVICE_MAX_AGE,
	};
	const encodedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
	const sig = await signPayload(secret, encodedPayload);
	return `${TOKEN_VERSION}.${encodedPayload}.${sig}`;
}

async function verifyEntryWithAnySecret(secrets: string[], entry: string, nowSeconds: number): Promise<TrustedPayload | null> {
	for (const secret of secrets) {
		const payload = await verifyEntry(secret, entry, nowSeconds);
		if (payload) return payload;
	}
	return null;
}

/**
 * Checks whether the incoming request carries a valid, unexpired, HMAC-signed
 * trusted-device cookie bound to this user's current security version and TOTP state.
 */
export async function hasValidTrustedDeviceCookie(
	env: CloudflareEnv,
	request: Request,
	user: TrustedDeviceUser,
): Promise<boolean> {
	const secrets = trustedDeviceVerificationSecrets(env);
	if (secrets.length === 0) return false;
	const raw = readCookieFromRequest(request, TRUSTED_DEVICE_COOKIE);
	if (!raw) return false;

	const nowSeconds = Math.floor(Date.now() / 1000);
	const expectedTotp = totpStamp(user);
	const entries = raw.split(ENTRY_SEPARATOR).filter(Boolean).slice(0, MAX_TRUSTED_USERS);

	for (const entry of entries) {
		const payload = await verifyEntryWithAnySecret(secrets, entry, nowSeconds);
		if (
			payload &&
			payload.u === user.id &&
			payload.v === user.securityVersion &&
			payload.t === expectedTotp
		) {
			return true;
		}
	}
	return false;
}

/**
 * Adds or refreshes a 30-day trusted-device token for `user` in an HttpOnly cookie,
 * preserving other valid trusted accounts on the same browser (up to MAX_TRUSTED_USERS).
 */
export async function attachTrustedDeviceCookie(
	env: CloudflareEnv,
	request: Request,
	response: NextResponse,
	user: TrustedDeviceUser,
): Promise<void> {
	const secret = trustedDeviceSecret(env);
	if (!secret) return;
	const verificationSecrets = trustedDeviceVerificationSecrets(env);

	const nowSeconds = Math.floor(Date.now() / 1000);
	const existingRaw = readCookieFromRequest(request, TRUSTED_DEVICE_COOKIE);
	const keptEntries: string[] = [];

	if (existingRaw) {
		const entries = existingRaw.split(ENTRY_SEPARATOR).filter(Boolean).slice(0, MAX_TRUSTED_USERS);
		for (const entry of entries) {
			const payload = await verifyEntryWithAnySecret(verificationSecrets, entry, nowSeconds);
			if (payload && payload.u !== user.id) {
				keptEntries.push(entry);
			}
		}
	}

	const freshEntry = await createEntry(secret, user, nowSeconds);
	const nextValue = [...keptEntries, freshEntry].slice(-MAX_TRUSTED_USERS).join(ENTRY_SEPARATOR);

	response.cookies.set(TRUSTED_DEVICE_COOKIE, nextValue, {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		path: "/",
		maxAge: TRUSTED_DEVICE_MAX_AGE,
	});
}

/**
 * Removes `userId`'s entry from the trusted-device cookie (e.g. on explicit logout),
 * keeping valid entries belonging to other accounts signed in on the same browser.
 */
export async function removeTrustedDeviceCookieEntry(
	env: CloudflareEnv,
	request: Request,
	response: NextResponse,
	userId: string,
): Promise<void> {
	const existingRaw = readCookieFromRequest(request, TRUSTED_DEVICE_COOKIE);
	if (!existingRaw) return;
	const verificationSecrets = trustedDeviceVerificationSecrets(env);
	if (verificationSecrets.length === 0) {
		response.cookies.set(TRUSTED_DEVICE_COOKIE, "", {
			httpOnly: true,
			secure: process.env.NODE_ENV === "production",
			sameSite: "lax",
			path: "/",
			maxAge: 0,
		});
		return;
	}

	const nowSeconds = Math.floor(Date.now() / 1000);
	const keptEntries: string[] = [];
	let removed = false;
	const entries = existingRaw.split(ENTRY_SEPARATOR).filter(Boolean).slice(0, MAX_TRUSTED_USERS);
	for (const entry of entries) {
		const payload = await verifyEntryWithAnySecret(verificationSecrets, entry, nowSeconds);
		if (!payload || payload.u === userId) {
			removed = true;
			continue;
		}
		keptEntries.push(entry);
	}
	if (!removed) return;

	response.cookies.set(TRUSTED_DEVICE_COOKIE, keptEntries.join(ENTRY_SEPARATOR), {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		path: "/",
		maxAge: keptEntries.length > 0 ? TRUSTED_DEVICE_MAX_AGE : 0,
	});
}
