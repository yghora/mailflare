export type SendAsMethod = "code" | "dns" | "smtp";
export type SmtpSecurity = "tls" | "starttls";

export const SEND_AS_CODE_TTL_MS = 15 * 60 * 1000;
export const SEND_AS_MAX_CODE_ATTEMPTS = 5;
/** Per user, so one account cannot fill the table or the admin's Domains list. */
export const SEND_AS_MAX_ADDRESSES = 20;
export const SEND_AS_MAX_DNS_DOMAINS = 5;

const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Lower-case address, or null when it is not one plain address. */
export function normalizeSendAsAddress(value: string): string | null {
	const address = value.trim().toLowerCase();
	return address.length <= 254 && ADDRESS.test(address) ? address : null;
}

export function sendAsDomain(address: string): string {
	return address.slice(address.lastIndexOf("@") + 1);
}

export const ALLOWED_SMTP_PORTS = [465, 587, 2525] as const;

export function isAllowedSmtpPort(port: number): boolean {
	return Number.isInteger(port) && (ALLOWED_SMTP_PORTS as readonly number[]).includes(port);
}

export function defaultSmtpPort(security: SmtpSecurity): number {
	return security === "tls" ? 465 : 587;
}

const WILDCARD_DNS_SUFFIXES = ["nip.io", "sslip.io", "xip.io", "traefik.me", "localtest.me", "lvh.me", "localhost.run"];

function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
	if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
	return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/**
 * An SMTP host comes from a user, so it must not reach this server's own network: no single-label names, no
 * local or internal names, no wildcard DNS services, and no address literal in a private, loopback or link-local range.
 */
export function isUnsafeSmtpHost(host: string): boolean {
	const name = host.trim().toLowerCase().replace(/\.$/, "");
	if (!name || name.length > 253) return true;
	if (name.includes(":") || name.startsWith("[")) return true;
	if (!name.includes(".")) return true;
	if (/\.(local|localhost|internal|lan|home|corp|intranet|test|invalid|example|arpa)$/.test(name)) return true;
	if (WILDCARD_DNS_SUFFIXES.some((suffix) => name === suffix || name.endsWith(`.${suffix}`))) return true;
	if (!/^[a-z0-9.-]+$/.test(name)) return true;
	for (const match of name.matchAll(/(?<![\d])(\d{1,3})[.-](\d{1,3})[.-](\d{1,3})[.-](\d{1,3})(?![\d])/g)) {
		if (isPrivateIpv4Octets(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]))) return true;
	}
	const parts = name.split(".");
	if (parts.every((part) => /^\d+$/.test(part))) {
		if (parts.length !== 4) return true;
		const [a, b, c, d] = parts.map(Number);
		return isPrivateIpv4Octets(a, b, c, d);
	}
	return false;
}

export function makeSendAsCode(): string {
	const [value] = crypto.getRandomValues(new Uint32Array(1));
	return String(value % 1_000_000).padStart(6, "0");
}

export async function hashSendAsCode(code: string, salt: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${code.trim()}`));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison of two hex digests. */
export function sameDigest(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
	return diff === 0;
}
