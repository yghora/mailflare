import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("security-wave3b", `
	export { getServerSecret } from "./src/lib/security/server-secret.ts";
	export {
		attachTrustedDeviceCookie,
		hasValidTrustedDeviceCookie,
		removeTrustedDeviceCookieEntry,
		TRUSTED_DEVICE_COOKIE,
	} from "./src/lib/auth/trusted-device.ts";
	export {
		TOTP_SECRET_ENC_PREFIX,
		isEncryptedTotpSecret,
		openTotpSecret,
		sealTotpSecret,
	} from "./src/lib/auth/totp-secrets.ts";
	export { totp as generateTotpCode, generateTotpSecret } from "./src/lib/auth/totp.ts";
	export { beginMfaEnrollment, confirmMfaEnrollment, verifySecondFactor } from "./src/lib/auth/mfa.ts";
	export { sealSecret, openSecret } from "./src/lib/plugins/secrets.ts";
	export { saveMcpCredential, McpPlaintextSecretError } from "./src/lib/agent/mcp/service.ts";
	export { hashPassword } from "./src/lib/auth/password.ts";
`);

const TEST_ENC_KEY = "overmail-test-encryption-key-0123456789abcdef";
const TEST_CF_TOKEN = "cf-operational-token-legacy-9876543210";

async function setupDb(t) {
	const fixture = await newDatabase(t);
	const hash = app.hashPassword("correct horse battery staple");
	fixture.sqlite.prepare(
		"INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, created_at) VALUES ('u1', 'u1@example.com', ?, 'User One', 'admin', 1, 1)",
	).run(hash);
	fixture.env.MAILFLARE_ENCRYPTION_KEY = TEST_ENC_KEY;
	globalThis.__mailflareNodeEnv = fixture.env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	return fixture;
}

test("M-01: getServerSecret prefers MAILFLARE_ENCRYPTION_KEY over CF_TOKEN", async () => {
	const secret = await app.getServerSecret({
		MAILFLARE_ENCRYPTION_KEY: TEST_ENC_KEY,
		CF_TOKEN: TEST_CF_TOKEN,
	});
	assert.equal(secret, TEST_ENC_KEY);

	const fallback = await app.getServerSecret({ CF_TOKEN: TEST_CF_TOKEN });
	assert.equal(fallback, TEST_CF_TOKEN);
});

test("M-01: trusted-device cookies verify legacy CF_TOKEN signatures and sign new cookies with MAILFLARE_ENCRYPTION_KEY", async () => {
	const user = { id: "u1", securityVersion: 2, totpConfirmedAt: new Date(1_700_000_000_000) };

	// Issue a cookie using legacy CF_TOKEN only (pre-Onda 3B state)
	const legacySet = {};
	const legacyRes = { cookies: { set: (name, value) => { legacySet[name] = value; } } };
	await app.attachTrustedDeviceCookie(
		{ CF_TOKEN: TEST_CF_TOKEN },
		new Request("https://overmail.overmidia.com/api/auth/mfa/verify"),
		legacyRes,
		user,
	);
	const legacyCookie = legacySet[app.TRUSTED_DEVICE_COOKIE];
	assert.ok(legacyCookie);

	// After adding MAILFLARE_ENCRYPTION_KEY, the existing legacy cookie STILL validates (zero disruption)
	const dualEnv = { MAILFLARE_ENCRYPTION_KEY: TEST_ENC_KEY, CF_TOKEN: TEST_CF_TOKEN };
	const legacyReq = new Request("https://overmail.overmidia.com/api/auth/login", {
		headers: { cookie: `${app.TRUSTED_DEVICE_COOKIE}=${legacyCookie}` },
	});
	assert.equal(await app.hasValidTrustedDeviceCookie(dualEnv, legacyReq, user), true);

	// Newly issued cookies are signed with MAILFLARE_ENCRYPTION_KEY and keep working even after CF_TOKEN rotates
	const newSet = {};
	const newRes = { cookies: { set: (name, value) => { newSet[name] = value; } } };
	await app.attachTrustedDeviceCookie(
		dualEnv,
		new Request("https://overmail.overmidia.com/api/auth/mfa/verify"),
		newRes,
		user,
	);
	const newReq = new Request("https://overmail.overmidia.com/api/auth/login", {
		headers: { cookie: `${app.TRUSTED_DEVICE_COOKIE}=${newSet[app.TRUSTED_DEVICE_COOKIE]}` },
	});
	assert.equal(
		await app.hasValidTrustedDeviceCookie({ MAILFLARE_ENCRYPTION_KEY: TEST_ENC_KEY, CF_TOKEN: "rotated-new-cf-token" }, newReq, user),
		true,
	);
	// Cookie signed with MAILFLARE_ENCRYPTION_KEY must NOT verify under CF_TOKEN alone
	assert.equal(await app.hasValidTrustedDeviceCookie({ CF_TOKEN: TEST_CF_TOKEN }, newReq, user), false);
});

test("M-01: TOTP secrets encrypt with enc:v1: bound to userId, dual-read legacy plaintext, and transparently migrate on login", async (t) => {
	const { env, sqlite } = await setupDb(t);

	// 1. Direct seal/open round-trip and AAD user binding
	const rawSecret = app.generateTotpSecret();
	const sealed = await app.sealTotpSecret(env, "u1", rawSecret);
	assert.ok(sealed.startsWith(app.TOTP_SECRET_ENC_PREFIX));
	assert.equal(app.isEncryptedTotpSecret(sealed), true);
	const opened = await app.openTotpSecret(env, "u1", sealed);
	assert.deepEqual(opened, { secret: rawSecret, needsMigration: false });
	// Ciphertext transplanted to another userId fails AES-GCM AAD verification
	await assert.rejects(() => app.openTotpSecret(env, "u2", sealed));

	// 2. Legacy plaintext dual-read + transparent re-encryption on verifySecondFactor (zero lockout)
	const legacySecret = app.generateTotpSecret();
	sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1, totp_confirmed_at = 1, totp_last_step = NULL WHERE id = 'u1'").run(legacySecret);
	const code1 = await app.generateTotpCode(legacySecret, Date.now() - 30_000);
	const res1 = await app.verifySecondFactor(env, { id: "u1", totpSecret: legacySecret, totpEnabled: true }, code1);
	assert.equal(res1, "totp");

	// Row in D1 must now be transparently migrated to enc:v1:...
	const migratedRow = sqlite.prepare("SELECT totp_secret FROM users WHERE id = 'u1'").get();
	assert.ok(migratedRow.totp_secret.startsWith(app.TOTP_SECRET_ENC_PREFIX));
	assert.notEqual(migratedRow.totp_secret, legacySecret);

	// Next TOTP login using the encrypted row also succeeds
	const code2 = await app.generateTotpCode(legacySecret, Date.now());
	const res2 = await app.verifySecondFactor(env, { id: "u1", totpSecret: migratedRow.totp_secret, totpEnabled: true }, code2);
	assert.equal(res2, "totp");

	// 3. New enrollment encrypts immediately at rest
	const enrolled = await app.beginMfaEnrollment(env, { id: "u1", email: "u1@example.com" });
	const enrolledRow = sqlite.prepare("SELECT totp_secret FROM users WHERE id = 'u1'").get();
	assert.ok(enrolledRow.totp_secret.startsWith(app.TOTP_SECRET_ENC_PREFIX));
	const confirmCode = await app.generateTotpCode(enrolled.secret, Date.now());
	const confirmed = await app.confirmMfaEnrollment(env, { id: "u1", totpSecret: enrolledRow.totp_secret, totpEnabled: false }, confirmCode);
	assert.equal(confirmed.ok, true);
});

test("M-01: plugins/secrets and mcp/service default to MAILFLARE_ENCRYPTION_KEY and refuse plaintext in production", async (t) => {
	const { env } = await setupDb(t);

	// Plugin secrets encrypt using MAILFLARE_ENCRYPTION_KEY
	const sealed = await app.sealSecret({ MAILFLARE_ENCRYPTION_KEY: TEST_ENC_KEY }, "my-plugin-secret", "plugin:setting");
	assert.ok(sealed.startsWith("enc1."));
	assert.equal(await app.openSecret({ MAILFLARE_ENCRYPTION_KEY: TEST_ENC_KEY }, sealed, "plugin:setting"), "my-plugin-secret");

	// Production refuses silent plaintext fallback in both plugins/secrets and mcp/service
	const prevNodeEnv = process.env.NODE_ENV;
	process.env.NODE_ENV = "production";
	t.after(() => { process.env.NODE_ENV = prevNodeEnv; });

	await assert.rejects(
		() => app.sealSecret({}, "my-plugin-secret", "plugin:setting"),
		/MAILFLARE_ENCRYPTION_KEY/,
	);
	await assert.rejects(
		() => app.saveMcpCredential({ ...env, MAILFLARE_ENCRYPTION_KEY: undefined, MCP_ENCRYPTION_KEY: undefined }, "u1", {
			name: "Test MCP",
			url: "https://mcp.example.com",
			auth: "bearer",
			secret: "secret-token",
		}, true),
		app.McpPlaintextSecretError,
	);
});
