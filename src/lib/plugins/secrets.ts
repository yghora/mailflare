/**
 * Secret plugin settings are stored as AES-256-GCM ciphertext using `PLUGIN_ENCRYPTION_KEY`,
 * `MCP_ENCRYPTION_KEY`, or the installation's `MAILFLARE_ENCRYPTION_KEY`. In production, refusing
 * plaintext fallback guarantees plugin secrets are never silently written unencrypted.
 */
const PREFIX = "enc1.";
const MIN_KEY_LENGTH = 16;

function secretKey(env: CloudflareEnv): string | null {
	const key = env.PLUGIN_ENCRYPTION_KEY || env.MCP_ENCRYPTION_KEY || env.MAILFLARE_ENCRYPTION_KEY;
	return key && key.length >= MIN_KEY_LENGTH ? key : null;
}

function candidateKeys(env: CloudflareEnv): string[] {
	return Array.from(
		new Set(
			[env.PLUGIN_ENCRYPTION_KEY, env.MCP_ENCRYPTION_KEY, env.MAILFLARE_ENCRYPTION_KEY]
				.filter((key): key is string => typeof key === "string" && key.length >= MIN_KEY_LENGTH),
		),
	);
}

async function cryptoKey(secret: string): Promise<CryptoKey> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
	return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

export async function sealSecret(env: CloudflareEnv, value: string, context: string): Promise<string> {
	const secret = secretKey(env);
	if (!secret) {
		if (process.env.NODE_ENV === "production") {
			throw new Error("MAILFLARE_ENCRYPTION_KEY or PLUGIN_ENCRYPTION_KEY is required in production to store plugin secrets.");
		}
		return value;
	}
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) }, await cryptoKey(secret), new TextEncoder().encode(value));
	return `${PREFIX}${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

export async function openSecret(env: CloudflareEnv, stored: string, context: string): Promise<string> {
	if (!stored.startsWith(PREFIX)) return stored;
	const keys = candidateKeys(env);
	if (keys.length === 0) throw new Error("This setting is encrypted, but MAILFLARE_ENCRYPTION_KEY / PLUGIN_ENCRYPTION_KEY is not set.");
	const [iv, data] = stored.slice(PREFIX.length).split(".");
	const ivBytes = fromBase64(iv);
	const dataBytes = fromBase64(data);
	const additionalData = new TextEncoder().encode(context);
	for (const key of keys) {
		try {
			const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivBytes, additionalData }, await cryptoKey(key), dataBytes);
			return new TextDecoder().decode(plain);
		} catch {
			// Try next configured encryption key candidate
		}
	}
	throw new Error("This setting could not be decrypted with the configured encryption keys.");
}
