import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("security-wave3a", `
	export { getCurrentUser } from "./src/lib/auth/cookies.ts";
	export { createSession, getSessionTokenFromRequestHeaders } from "./src/lib/auth/session.ts";
	export { hashPassword } from "./src/lib/auth/password.ts";
	export { hasValidSessionMutationOrigin } from "./src/lib/auth/origin.ts";
	export { isUnsafeSmtpHost, isAllowedSmtpPort } from "./src/lib/send-as/utils.ts";
	export { checkEndpoint } from "./packages/plugin-email-client/src/server/providers.ts";
	export { assertSafeMailSocketHost } from "./src/lib/mail-connectors/socket.ts";
	export { requestPasswordReset } from "./src/lib/auth/password-reset.ts";
	export { allowPublicEndpointRequest } from "./src/lib/auth/rate-limit.ts";
	export { PublicAppError, toPublicErrorMessage } from "./src/lib/http/errors.ts";
	export { hasValidImageMagicBytes } from "./src/lib/avatar-images.ts";
	export { GET as getSearchIndex } from "./src/app/api/admin/search-index/route.ts";
	export { POST as postSeed } from "./src/app/api/seed/route.ts";
`);

async function setupDb(t) {
	const fixture = await newDatabase(t);
	const hash = app.hashPassword("correct horse battery staple");
	fixture.sqlite.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, can_manage_users, reset_email, created_at) VALUES ('primary', 'primary@example.com', ?, 'Primary', 'admin', 1, 1, 'rec@example.net', 1)").run(hash);
	fixture.sqlite.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, can_manage_users, reset_email, created_at) VALUES ('delegated', 'delegated@example.com', ?, 'Delegated', 'admin', 0, 1, 'del@example.net', 1)").run(hash);
	globalThis.__mailflareNodeEnv = fixture.env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	return fixture;
}

test("C-04: web sessions authenticate strictly via ep_session cookie and reject Bearer session tokens", async (t) => {
	const { env } = await setupDb(t);
	const token = await app.createSession(env, "primary");

	// Bearer token is ignored for getCurrentUser & getSessionTokenFromRequestHeaders
	const bearerReq = new Request("https://overmail.overmidia.com/api/auth/me", {
		method: "GET",
		headers: { Authorization: `Bearer ${token}` },
	});
	assert.equal(app.getSessionTokenFromRequestHeaders(bearerReq), undefined);
	assert.equal(await app.getCurrentUser(env, bearerReq), null);

	// Cookie works for GET and same-origin POST, and rejects cross-origin POST even with Bearer header
	const cookieGet = new Request("https://overmail.overmidia.com/api/auth/me", {
		method: "GET",
		headers: { Cookie: `ep_session=${token}` },
	});
	assert.equal((await app.getCurrentUser(env, cookieGet))?.id, "primary");

	const crossOriginPost = new Request("https://overmail.overmidia.com/api/settings/profile", {
		method: "POST",
		headers: { Cookie: `ep_session=${token}`, Authorization: `Bearer ${token}`, Origin: "https://evil.example" },
	});
	assert.equal(app.hasValidSessionMutationOrigin(crossOriginPost), false);
	assert.equal(await app.getCurrentUser(env, crossOriginPost), null);

	const sameOriginPost = new Request("https://overmail.overmidia.com/api/settings/profile", {
		method: "POST",
		headers: { Cookie: `ep_session=${token}`, Origin: "https://overmail.overmidia.com" },
	});
	assert.equal((await app.getCurrentUser(env, sameOriginPost))?.id, "primary");
});

test("A-04: blocks private/wildcard hostnames and restricts send-as ports to 465/587/2525", async () => {
	assert.equal(app.isUnsafeSmtpHost("127.0.0.1.nip.io"), true);
	assert.equal(app.isUnsafeSmtpHost("169-254-169-254.sslip.io"), true);
	assert.equal(app.isUnsafeSmtpHost("localhost.localdomain"), false); // validated by DNS resolution too
	assert.equal(app.isUnsafeSmtpHost("redis.internal"), true);
	assert.equal(app.isAllowedSmtpPort(465), true);
	assert.equal(app.isAllowedSmtpPort(587), true);
	assert.equal(app.isAllowedSmtpPort(2525), true);
	assert.equal(app.isAllowedSmtpPort(25), false);
	assert.equal(app.isAllowedSmtpPort(6379), false);

	assert.throws(() => app.checkEndpoint("smtp", { host: "127.0.0.1.nip.io", port: 587, security: "starttls" }));
	assert.throws(() => app.checkEndpoint("imap", { host: "10.0.0.1.sslip.io", port: 993, security: "tls" }));
	assert.deepEqual(app.checkEndpoint("smtp", { host: "smtp.example.com", port: 587, security: "starttls" }), {
		host: "smtp.example.com",
		port: 587,
		security: "starttls",
	});

	await assert.rejects(() => app.assertSafeMailSocketHost("127.0.0.1"), /not allowed/);
	await assert.rejects(() => app.assertSafeMailSocketHost("169.254.169.254"), /not allowed/);
	await assert.rejects(() => app.assertSafeMailSocketHost("127.0.0.1.nip.io"), /not allowed/);
	await assert.rejects(() => app.assertSafeMailSocketHost("localhost"), /not allowed/);
});

test("M-03: password reset enforces 2-minute cooldown and max 5/hour cap per account", async (t) => {
	const { env, sqlite } = await setupDb(t);
	const tFn = (k) => k;

	// First request inserts 1 token
	await app.requestPasswordReset(env, "primary@example.com", "https://overmail.overmidia.com", tFn);
	assert.equal(sqlite.prepare("SELECT count(*) AS c FROM password_reset_tokens WHERE user_id = 'primary'").get().c, 1);

	// Immediate second request is silently skipped by 2-minute cooldown
	await app.requestPasswordReset(env, "primary@example.com", "https://overmail.overmidia.com", tFn);
	assert.equal(sqlite.prepare("SELECT count(*) AS c FROM password_reset_tokens WHERE user_id = 'primary'").get().c, 1);

	// Backdate 5 tokens inside the last hour (older than 2 min) -> hourly cap blocks a 6th
	const tenMinAgo = Math.floor((Date.now() - 10 * 60 * 1000) / 1000);
	sqlite.prepare("UPDATE password_reset_tokens SET created_at = ? WHERE user_id = 'primary'").run(tenMinAgo);
	for (let i = 0; i < 4; i++) {
		sqlite.prepare("INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, 'primary', ?, ?, ?)")
			.run(`tok_${i}`, `hash_${i}`, tenMinAgo + 1800, tenMinAgo - i * 180);
	}
	assert.equal(sqlite.prepare("SELECT count(*) AS c FROM password_reset_tokens WHERE user_id = 'primary'").get().c, 5);
	await app.requestPasswordReset(env, "primary@example.com", "https://overmail.overmidia.com", tFn);
	assert.equal(sqlite.prepare("SELECT count(*) AS c FROM password_reset_tokens WHERE user_id = 'primary'").get().c, 5);
});

test("M-03: allowPublicEndpointRequest uses distributed binding when present", async () => {
	const calls = [];
	const fakeEnv = {
		PUBLIC_RATE_LIMIT: {
			limit: async ({ key }) => {
				calls.push(key);
				return { success: calls.length <= 1 };
			},
		},
	};
	const req = new Request("https://overmail.overmidia.com/api/drive/public/abc", {
		headers: { "cf-connecting-ip": "203.0.113.5" },
	});
	assert.equal(await app.allowPublicEndpointRequest(fakeEnv, req, "drive-public"), true);
	assert.equal(await app.allowPublicEndpointRequest(fakeEnv, req, "drive-public"), false);
	assert.deepEqual(calls, ["drive-public:203.0.113.5", "drive-public:203.0.113.5"]);
});

test("M-05 & M-07 & Low: PublicAppError, primary-only search-index, image magic bytes, and ENABLE_DEV_SEED opt-in", async (t) => {
	const { env } = await setupDb(t);

	// M-05: PublicAppError exposes safe message; generic Error is masked
	assert.equal(app.toPublicErrorMessage(new app.PublicAppError("Safe message", 400), "Fallback"), "Safe message");
	assert.equal(app.toPublicErrorMessage(new Error("SQLITE_CONSTRAINT: internal table xyz"), "Fallback"), "Fallback");

	// M-07: Delegated admin gets 403 on GET /api/admin/search-index
	const delegatedToken = await app.createSession(env, "delegated");
	const res = await app.getSearchIndex(new Request("https://overmail.overmidia.com/api/admin/search-index", {
		headers: { Cookie: `ep_session=${delegatedToken}` },
	}));
	assert.equal(res.status, 403);

	// Low: Magic bytes validation
	assert.equal(app.hasValidImageMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"), true);
	assert.equal(app.hasValidImageMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"), true);
	assert.equal(app.hasValidImageMagicBytes(new TextEncoder().encode("RIFF1234WEBP"), "image/webp"), true);
	assert.equal(app.hasValidImageMagicBytes(new TextEncoder().encode("<svg onload=alert(1)>"), "image/png"), false);
	assert.equal(app.hasValidImageMagicBytes(new TextEncoder().encode("<html>fake</html>"), "image/webp"), false);

	// Low: /api/seed requires ENABLE_DEV_SEED=true
	delete process.env.ENABLE_DEV_SEED;
	const seedBlocked = await app.postSeed(new Request("http://localhost/api/seed", { method: "POST" }));
	assert.equal(seedBlocked.status, 403);
});
