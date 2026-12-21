#!/usr/bin/env node
/**
 * Idempotent helper to encrypt any legacy plaintext `users.totp_secret` rows in Cloudflare D1
 * using the exact `enc:v1:` AES-256-GCM format read by `src/lib/auth/totp-secrets.ts`.
 *
 * Usage (dry-run by default):
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... MAILFLARE_ENCRYPTION_KEY=... node scripts/encrypt-legacy-totp.mjs
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... MAILFLARE_ENCRYPTION_KEY=... node scripts/encrypt-legacy-totp.mjs --apply
 */
import crypto from "node:crypto";

const PREFIX = "enc:v1:";
const APPLY = process.argv.includes("--apply");
const DB_NAME = process.env.OVERMAIL_D1_NAME || "mailflare";
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ENCRYPTION_KEY = process.env.MAILFLARE_ENCRYPTION_KEY?.trim();

if (!ACCOUNT_ID || !API_TOKEN) {
	console.error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
	process.exit(1);
}
if (!ENCRYPTION_KEY || ENCRYPTION_KEY.length < 16) {
	console.error("Set MAILFLARE_ENCRYPTION_KEY (at least 16 characters).");
	process.exit(1);
}

const API_BASE = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database`;

async function cfFetch(url, options = {}) {
	const res = await fetch(url, {
		...options,
		headers: {
			Authorization: `Bearer ${API_TOKEN}`,
			"Content-Type": "application/json",
			...(options.headers || {}),
		},
	});
	const data = await res.json();
	if (!res.ok || !data.success) {
		throw new Error(`Cloudflare API error (${res.status}): ${JSON.stringify(data.errors || data)}`);
	}
	return data.result;
}

async function resolveDatabaseId(name) {
	const list = await cfFetch(`${API_BASE}?name=${encodeURIComponent(name)}`);
	const db = list.find((item) => item.name === name);
	if (!db) throw new Error(`D1 database "${name}" not found`);
	return db.uuid;
}

async function queryD1(dbId, sql, params = []) {
	const results = await cfFetch(`${API_BASE}/${dbId}/query`, {
		method: "POST",
		body: JSON.stringify({ sql, params }),
	});
	const first = results?.[0];
	if (!first?.success) throw new Error(`D1 query failed: ${sql}`);
	return first.results || [];
}

function sealTotpSecret(userId, plaintext) {
	const key = crypto.createHash("sha256").update(`overmail-totp-secret-v1\n${ENCRYPTION_KEY}`, "utf8").digest();
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
	cipher.setAAD(Buffer.from(`totp:${userId}`, "utf8"));
	const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
	return `${PREFIX}${iv.toString("base64")}.${ciphertext.toString("base64")}`;
}

async function main() {
	const dbId = await resolveDatabaseId(DB_NAME);
	const rows = await queryD1(dbId, "SELECT id, totp_secret FROM users WHERE totp_secret IS NOT NULL;");
	const legacy = rows.filter((row) => typeof row.totp_secret === "string" && row.totp_secret.length > 0 && !row.totp_secret.startsWith(PREFIX));
	console.log(`Found ${rows.length} user(s) with TOTP configured; ${legacy.length} legacy plaintext row(s) pending encryption.`);
	if (!APPLY) {
		console.log("Dry run complete. Re-run with --apply to encrypt legacy rows in place.");
		return;
	}
	let migrated = 0;
	for (const row of legacy) {
		const sealed = sealTotpSecret(row.id, row.totp_secret);
		await queryD1(dbId, "UPDATE users SET totp_secret = ? WHERE id = ? AND totp_secret = ?;", [sealed, row.id, row.totp_secret]);
		migrated += 1;
	}
	console.log(`Encrypted ${migrated} legacy TOTP secret(s) with prefix "${PREFIX}".`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
