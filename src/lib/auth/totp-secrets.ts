/**
 * Encrypts users.totpSecret at rest using AES-256-GCM derived from MAILFLARE_ENCRYPTION_KEY.
 *
 * Format: `enc:v1:<base64(12-byte iv)>.<base64(ciphertext+tag)>` with AAD `totp:<userId>`.
 * Dual-read support guarantees zero 2FA lockout: legacy plaintext Base32 secrets stored before
 * encryption was enabled continue to verify and are transparently re-encrypted on next login.
 */
export const TOTP_SECRET_ENC_PREFIX = "enc:v1:";
const MIN_KEY_LENGTH = 16;

function rawEncryptionKey(env: Partial<CloudflareEnv>): string | null {
	const key = env.MAILFLARE_ENCRYPTION_KEY?.trim();
	return key && key.length >= MIN_KEY_LENGTH ? key : null;
}

export function isTotpEncryptionAvailable(env: Partial<CloudflareEnv>): boolean {
	return rawEncryptionKey(env) !== null;
}

export function isEncryptedTotpSecret(stored: string): boolean {
	return stored.startsWith(TOTP_SECRET_ENC_PREFIX);
}

async function deriveTotpKey(secret: string): Promise<CryptoKey> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(`overmail-totp-secret-v1\n${secret}`),
	);
	return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
	return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
	const binary = atob(value);
	const bytes = new Uint8Array(new ArrayBuffer(binary.length));
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

function aadForUser(userId: string): Uint8Array<ArrayBuffer> {
	const encoded = new TextEncoder().encode(`totp:${userId}`);
	const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
	copy.set(encoded);
	return copy;
}

export async function sealTotpSecret(
	env: Partial<CloudflareEnv>,
	userId: string,
	plaintextSecret: string,
): Promise<string> {
	const secret = rawEncryptionKey(env);
	if (!secret) {
		if (process.env.NODE_ENV === "production") {
			throw new Error("MAILFLARE_ENCRYPTION_KEY (at least 16 characters) is required to encrypt TOTP secrets in production");
		}
		return plaintextSecret;
	}
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const encrypted = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: aadForUser(userId) },
		await deriveTotpKey(secret),
		new TextEncoder().encode(plaintextSecret),
	);
	return `${TOTP_SECRET_ENC_PREFIX}${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}`;
}

/**
 * Opens a stored TOTP secret. Supports both encrypted (`enc:v1:...`) and legacy plaintext
 * Base32 secrets so existing 2FA accounts are never locked out. When `needsMigration` is true,
 * the caller should transparently re-save `sealTotpSecret(...)` after a valid code match.
 */
export async function openTotpSecret(
	env: Partial<CloudflareEnv>,
	userId: string,
	stored: string,
): Promise<{ secret: string; needsMigration: boolean }> {
	if (!isEncryptedTotpSecret(stored)) {
		return { secret: stored, needsMigration: isTotpEncryptionAvailable(env) };
	}
	const keyMaterial = rawEncryptionKey(env);
	if (!keyMaterial) {
		throw new Error("Stored TOTP secret is encrypted, but MAILFLARE_ENCRYPTION_KEY is not configured");
	}
	const payload = stored.slice(TOTP_SECRET_ENC_PREFIX.length);
	const dot = payload.indexOf(".");
	if (dot <= 0) throw new Error("Stored TOTP secret is malformed");
	const iv = fromBase64(payload.slice(0, dot));
	const ciphertext = fromBase64(payload.slice(dot + 1));
	const plain = await crypto.subtle.decrypt(
		{ name: "AES-GCM", iv, additionalData: aadForUser(userId) },
		await deriveTotpKey(keyMaterial),
		ciphertext,
	);
	return { secret: new TextDecoder().decode(plain), needsMigration: false };
}
