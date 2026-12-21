import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("security-wave1", `
	export { PATCH as patchAccount } from "./src/app/api/accounts/[id]/route.ts";
	export { createSession } from "./src/lib/auth/session.ts";
	export { hashPassword, verifyPassword, PASSWORDLESS_PASSWORD_HASH } from "./src/lib/auth/password.ts";
	export { createStepUpGrant } from "./src/lib/auth/webauthn/grants.ts";
	export { deleteAccounts } from "./src/lib/accounts/deletion.ts";
	export { resolveAccounts } from "./src/lib/auth/accounts.ts";
	export { attachTrustedDeviceCookie, hasValidTrustedDeviceCookie, removeTrustedDeviceCookieEntry } from "./src/lib/auth/trusted-device.ts";
	export { assertOutboundSendLimits, assertScheduleWithinHorizon, extractScheduleVersion, stampScheduleVersion } from "./src/lib/email/outbound-limits.ts";
	export { rescheduleScheduledSendWithVersion } from "./src/lib/email/scheduled.ts";
	export { processOutboundQueue } from "./src/lib/email/send.ts";
	export { isDeviceLoginAccountLocked, recordFailedDeviceLoginAttempt, clearFailedDeviceLoginAttempts } from "./src/lib/auth/device-login-attempts.ts";
	export { parseImapFolderListRequest } from "./src/app/api/import/imap/folders/utils.ts";
	export { parseImapImportRequest } from "./src/app/api/import/imap/utils.ts";
`);

async function setupBase(t) {
	const fixture = await newDatabase(t, `
		INSERT INTO license_settings (id, instance_id, plan, state, updated_at) VALUES ('default', 'inst', 'team', 'active', 1);
	`);
	const hash = app.hashPassword("correct horse battery staple");
	fixture.sqlite.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, can_manage_users, created_at) VALUES ('admin', 'admin@example.com', ?, 'Admin', 'admin', 1, 1, 1)").run(hash);
	fixture.sqlite.prepare("INSERT INTO users (id, email, password_hash, name, role, created_by_user_id, created_at) VALUES ('member', 'member@example.com', ?, 'Member', 'user', 'admin', 1)").run(hash);
	fixture.env.MAILFLARE_ENCRYPTION_KEY = "unit-test-encryption-key-at-least-32-chars";
	globalThis.__mailflareNodeEnv = fixture.env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	const token = await app.createSession(fixture.env, "admin");
	const patch = (id, body) => app.patchAccount(new Request(`http://localhost/api/accounts/${id}`, {
		method: "PATCH",
		headers: { "content-type": "application/json", cookie: `ep_session=${token}`, origin: "http://localhost" },
		body: JSON.stringify({ name: "Member", role: "user", disabled: false, canManageMailboxes: false, ...body }),
	}), { params: Promise.resolve({ id }) });
	return { ...fixture, token, patch };
}

test("A-02: changing resetEmail or admin privileges requires matching step-up grant and bumps security_version", async (t) => {
	const { env, sqlite, token, patch } = await setupBase(t);

	// Rejected without grant
	assert.equal((await patch("member", { resetEmail: "recovery@example.net" })).status, 401);
	assert.equal((await patch("member", { role: "admin" })).status, 401);

	// Wrong action grant rejected
	const wrongGrant = await app.createStepUpGrant(env, { userId: "admin", sessionToken: token, action: "admin.forwarding_email", targetUserId: "member", expectedActorSecurityVersion: 0 });
	assert.equal((await patch("member", { resetEmail: "recovery@example.net", stepUpToken: wrongGrant })).status, 401);

	// Combining two sensitive changes rejected with 400
	assert.equal((await patch("member", { resetEmail: "recovery@example.net", role: "admin", stepUpToken: "any-token-1234" })).status, 400);

	// Valid recovery email grant succeeds and bumps security_version
	const recGrant = await app.createStepUpGrant(env, { userId: "admin", sessionToken: token, action: "admin.recovery_email", targetUserId: "member", expectedActorSecurityVersion: 0 });
	assert.equal((await patch("member", { resetEmail: "recovery@example.net", stepUpToken: recGrant })).status, 200);
	const afterRec = sqlite.prepare("SELECT reset_email, security_version FROM users WHERE id = 'member'").get();
	assert.equal(afterRec.reset_email, "recovery@example.net");
	assert.equal(afterRec.security_version, 1);

	// Valid role_change grant succeeds and bumps security_version again
	const roleGrant = await app.createStepUpGrant(env, { userId: "admin", sessionToken: token, action: "admin.role_change", targetUserId: "member", expectedActorSecurityVersion: 0 });
	assert.equal((await patch("member", { role: "admin", stepUpToken: roleGrant })).status, 200);
	const afterRole = sqlite.prepare("SELECT role, security_version FROM users WHERE id = 'member'").get();
	assert.equal(afterRole.role, "admin");
	assert.equal(afterRole.security_version, 2);
});

test("M-02: disabling or soft-deleting revokes sessions, API keys, and bumps security_version; resolveAccounts drops deleted users", async (t) => {
	const { env, sqlite, patch } = await setupBase(t);
	const memberToken = await app.createSession(env, "member");
	sqlite.prepare("INSERT INTO api_keys (id, kind, user_id, name, prefix, key_hash, scopes, created_at) VALUES ('k1', 'jmap', 'member', 'Phone', 'ep_1', 'h1', '[\"jmap\"]', 1)").run();

	// Disable member -> revokes sessions, keys, and bumps security_version
	assert.equal((await patch("member", { disabled: true })).status, 200);
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM sessions WHERE user_id = 'member'").get().n, 0);
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM api_keys WHERE user_id = 'member'").get().n, 0);
	assert.equal(sqlite.prepare("SELECT security_version FROM users WHERE id = 'member'").get().security_version, 1);

	// Re-enable, issue new session & key, then soft-delete
	assert.equal((await patch("member", { disabled: false })).status, 200);
	const memberToken2 = await app.createSession(env, "member");
	sqlite.prepare("INSERT INTO api_keys (id, kind, user_id, name, prefix, key_hash, scopes, created_at) VALUES ('k2', 'app', 'member', 'Mail', 'ep_2', 'h2', '[\"jmap\"]', 1)").run();
	const deleted = await app.deleteAccounts(env, { id: "admin", email: "admin@example.com", name: "Admin", role: "admin", isPrimaryAdmin: true, canManageMailboxes: true, canManageDomains: true, canManageUsers: true }, { ids: ["member"] });
	assert.equal(deleted.ok, true);
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM sessions WHERE user_id = 'member'").get().n, 0);
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM api_keys WHERE user_id = 'member'").get().n, 0);
	assert.equal(sqlite.prepare("SELECT security_version FROM users WHERE id = 'member'").get().security_version, 2);
	assert.deepEqual(await app.resolveAccounts(env, [memberToken, memberToken2]), []);
});

test("M-02: removeTrustedDeviceCookieEntry removes only the logged-out user", async (t) => {
	const { env } = await setupBase(t);
	const cookiesMap = new Map();
	const fakeResponse = { cookies: { set: (name, value, opts) => cookiesMap.set(name, { value, opts }) } };
	const userA = { id: "admin", securityVersion: 0, totpConfirmedAt: null };
	const userB = { id: "member", securityVersion: 0, totpConfirmedAt: null };

	await app.attachTrustedDeviceCookie(env, new Request("https://overmail.overmidia.com/login"), fakeResponse, userA);
	const reqWithA = new Request("https://overmail.overmidia.com/login", { headers: { cookie: `ep_trusted_device=${cookiesMap.get("ep_trusted_device").value}` } });
	await app.attachTrustedDeviceCookie(env, reqWithA, fakeResponse, userB);
	const reqWithAB = new Request("https://overmail.overmidia.com/login", { headers: { cookie: `ep_trusted_device=${cookiesMap.get("ep_trusted_device").value}` } });

	assert.equal(await app.hasValidTrustedDeviceCookie(env, reqWithAB, userA), true);
	assert.equal(await app.hasValidTrustedDeviceCookie(env, reqWithAB, userB), true);

	await app.removeTrustedDeviceCookieEntry(env, reqWithAB, fakeResponse, userA.id);
	const reqAfterLogout = new Request("https://overmail.overmidia.com/login", { headers: { cookie: `ep_trusted_device=${cookiesMap.get("ep_trusted_device").value}` } });
	assert.equal(await app.hasValidTrustedDeviceCookie(env, reqAfterLogout, userA), false);
	assert.equal(await app.hasValidTrustedDeviceCookie(env, reqAfterLogout, userB), true);
});

test("A-03 & M-04: device login per-account lockout triggers at 5 failures and verifyPassword rejects missing/passkey-only safely", async (t) => {
	const { env } = await setupBase(t);
	assert.equal(app.verifyPassword("anything", null), false);
	assert.equal(app.verifyPassword("anything", app.PASSWORDLESS_PASSWORD_HASH), false);

	const req = new Request("https://overmail.overmidia.com/api/auth/device", { headers: { "cf-connecting-ip": "203.0.113.10" } });
	for (let i = 0; i < 4; i++) {
		await app.recordFailedDeviceLoginAttempt(env, "member", req);
		assert.equal(await app.isDeviceLoginAccountLocked(env, "member"), false);
	}
	await app.recordFailedDeviceLoginAttempt(env, "member", req);
	assert.equal(await app.isDeviceLoginAccountLocked(env, "member"), true);

	await app.clearFailedDeviceLoginAttempts(env, "member");
	assert.equal(await app.isDeviceLoginAccountLocked(env, "member"), false);
});

test("C-03: outbound limits (hourly, daily recipients, 90d horizon, max scheduled) and scheduleVersion anti-amplification", async (t) => {
	const { env, sqlite } = await setupBase(t);
	const db = app.getDb(env);
	const customEnv = { ...env, OUTBOUND_MAX_EMAILS_PER_HOUR: "2", OUTBOUND_MAX_RECIPIENTS_PER_DAY: "5", OUTBOUND_MAX_SCHEDULE_DAYS: "90", OUTBOUND_MAX_SCHEDULED_JOBS: "1" };

	// Horizon check (> 90 days rejected, <= 89 days allowed)
	assert.doesNotThrow(() => app.assertScheduleWithinHorizon(customEnv, new Date(Date.now() + 89 * 86_400_000)));
	assert.throws(() => app.assertScheduleWithinHorizon(customEnv, new Date(Date.now() + 95 * 86_400_000)), /90 days/);

	// Insert 1 scheduled job -> hits maxScheduledJobs = 1
	const nowSec = Math.floor(Date.now() / 1000);
	sqlite.prepare("INSERT INTO domains (id, user_id, hostname, zone_id, status, created_at) VALUES ('d1', 'member', 'example.com', 'z1', 'active', 1)").run();
	sqlite.prepare("INSERT INTO mailboxes (id, user_id, domain_id, local_part, created_at) VALUES ('mb1', 'member', 'd1', 'member', 1)").run();
	sqlite.prepare("INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, subject, status, created_at) VALUES ('m1', 'member', 'mb1', 'outbound', 'member@example.com', 'a@x.com, b@x.com, c@x.com', 'Hi', 'queued', ?)").run(nowSec);
	const future1 = nowSec + 48 * 3600;
	sqlite.prepare("INSERT INTO outbound_jobs (id, user_id, message_id, status, payload, scheduled_at, created_at, updated_at) VALUES ('j1', 'member', 'm1', 'queued', ?, ?, ?, ?)").run(
		JSON.stringify({ userId: "member", from: "member@example.com", to: ["a@x.com"], mailboxId: "mb1", subject: "Hi", scheduleVersion: "sv_v1" }),
		future1,
		nowSec,
		nowSec,
	);

	await assert.rejects(() => app.assertOutboundSendLimits(customEnv, db, { userId: "member", recipientCount: 1, isScheduled: true }), /at most 1 scheduled/);
	await assert.rejects(() => app.assertOutboundSendLimits(customEnv, db, { userId: "member", recipientCount: 3, isScheduled: false }), /Daily recipient limit/);
	await assert.doesNotReject(() => app.assertOutboundSendLimits(customEnv, db, { userId: "member", recipientCount: 2, isScheduled: false }));

	// Reschedule rotates scheduleVersion; stale queue message is dropped without re-enqueueing
	const enqueued = [];
	env.OUTBOUND_QUEUE = { send: (msg) => { enqueued.push(msg); } };
	const future2 = new Date(Date.now() + 72 * 3600 * 1000);
	const res = await app.rescheduleScheduledSendWithVersion(db, "m1", future2);
	assert.ok(res && res.jobId === "j1" && res.scheduleVersion !== "sv_v1");

	// Stale copy with old sv_v1 -> dropped (0 re-enqueues)
	await app.processOutboundQueue(env, { kind: "email.scheduled", jobId: "j1", messageId: "m1", scheduledAt: new Date(future1 * 1000).toISOString(), scheduleVersion: "sv_v1" });
	assert.equal(enqueued.length, 0);

	// Current copy with new scheduleVersion -> re-enqueued once carrying current version
	await app.processOutboundQueue(env, { kind: "email.scheduled", jobId: "j1", messageId: "m1", scheduledAt: future2.toISOString(), scheduleVersion: res.scheduleVersion });
	assert.equal(enqueued.length, 1);
	assert.equal(enqueued[0].scheduleVersion, res.scheduleVersion);

	// Legacy job without scheduleVersion still re-enqueues cleanly (backwards compatibility)
	sqlite.prepare("INSERT INTO outbound_jobs (id, user_id, message_id, status, payload, scheduled_at, created_at, updated_at) VALUES ('j_legacy', 'member', 'm1', 'queued', ?, ?, ?, ?)").run(
		JSON.stringify({ userId: "member", from: "member@example.com", to: ["a@x.com"], mailboxId: "mb1", subject: "Legacy" }),
		future1,
		nowSec,
		nowSec,
	);
	await app.processOutboundQueue(env, { kind: "email.scheduled", jobId: "j_legacy", messageId: "m1", scheduledAt: new Date(future1 * 1000).toISOString() });
	assert.equal(enqueued.length, 2);
});

test("M-06: IMAP import parsers restrict ports to 993 and 143 only", () => {
	assert.equal(app.parseImapFolderListRequest({ host: "imap.example.com", port: 993, username: "u", password: "p" }).port, 993);
	assert.equal(app.parseImapFolderListRequest({ host: "imap.example.com", port: 143, username: "u", password: "p" }).port, 143);
	assert.throws(() => app.parseImapFolderListRequest({ host: "imap.example.com", port: 22, username: "u", password: "p" }), /993 or 143/);
	assert.throws(() => app.parseImapImportRequest({ mailboxId: "mb1", host: "imap.example.com", port: 8080, username: "u", password: "p", sources: [{ folder: "INBOX" }] }), /993 or 143/);
});
