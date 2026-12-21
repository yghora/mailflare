import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("security-wave2", `
	export { assertAiBudgetAvailable, AiBudgetExceededError } from "./src/lib/ai/budget.ts";
	export { recordAiUsage } from "./src/lib/ai/usage.ts";
	export { allowAgentRequest } from "./src/lib/agent/rate-limit.ts";
	export { checkUserStorageForAdditionalBytes } from "./src/lib/storage/quota.ts";
	export { exportMailboxToMbox, exportMailboxToMboxStream } from "./src/lib/export/mbox.ts";
	export { filterToSql } from "./packages/plugin-app-email/src/jmap/email-query.ts";
	export { emailSet, threadGet, searchSnippetGet } from "./packages/plugin-app-email/src/jmap/emails.ts";
	export { emailSubmissionSet } from "./packages/plugin-app-email/src/jmap/identities.ts";
	export { sweepOrphanedRawMail } from "./packages/plugin-app-email/src/system/lib/email/raw-sweeper.ts";
	export { POST as retryAgentJob } from "./src/app/api/agent/jobs/[id]/retry/route.ts";
	export { POST as postAgentChat } from "./src/app/api/agent/chat/route.ts";
	export { getAgentEnabled, isAgentEnabledByEnv } from "./src/lib/agent/provider.ts";
	export { createSession } from "./src/lib/auth/session.ts";
	export { hashPassword } from "./src/lib/auth/password.ts";
`);

async function setupDb(t) {
	const fixture = await newDatabase(t);
	const hash = app.hashPassword("correct horse battery staple");
	fixture.sqlite.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, storage_quota_bytes, created_at) VALUES ('admin', 'admin@example.com', ?, 'Admin', 'admin', 1, NULL, 1)").run(hash);
	fixture.sqlite.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, storage_quota_bytes, created_at) VALUES ('client', 'client@example.com', ?, 'Client', 'user', 0, 1000, 1)").run(hash);
	fixture.sqlite.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, storage_quota_bytes, created_at) VALUES ('unlimited_client', 'unlim@example.com', ?, 'Unlim', 'user', 0, 0, 1)").run(hash);
	fixture.sqlite.prepare("INSERT INTO domains (id, user_id, hostname, zone_id, status, created_at) VALUES ('d1', 'admin', 'example.com', 'z1', 'active', 1)").run();
	fixture.sqlite.prepare("INSERT INTO mailboxes (id, user_id, domain_id, local_part, created_at) VALUES ('mb1', 'admin', 'd1', 'admin', 1)").run();
	globalThis.__mailflareNodeEnv = fixture.env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	return fixture;
}

test("C-01: assertAiBudgetAvailable enforces user daily, user monthly, and global daily budgets", async (t) => {
	const { env, sqlite } = await setupDb(t);
	const now = new Date();
	const nowSec = Math.floor(now.getTime() / 1000);
	const envWithBudgets = {
		...env,
		AI_DAILY_BUDGET_USD_USER: "0.50",
		AI_MONTHLY_BUDGET_USD_USER: "1.00",
		AI_DAILY_BUDGET_USD_GLOBAL: "1.20",
	};

	// Initially under budget
	await assert.doesNotReject(() => app.assertAiBudgetAvailable(envWithBudgets, "client", now));

	// Record $0.50 for client today -> blocks client daily, admin still allowed
	sqlite.prepare("INSERT INTO ai_usage (id, created_at, user_id, provider, model, source, cost_usd_micros) VALUES ('u1', ?, 'client', 'openai', 'gpt', 'chat', 500000)").run(nowSec);
	await assert.rejects(
		() => app.assertAiBudgetAvailable(envWithBudgets, "client", now),
		(err) => err instanceof app.AiBudgetExceededError && err.scope === "user_daily",
	);
	await assert.doesNotReject(() => app.assertAiBudgetAvailable(envWithBudgets, "admin", now));

	// Record $0.70 for admin today -> hits global daily ($1.20) for everyone
	sqlite.prepare("INSERT INTO ai_usage (id, created_at, user_id, provider, model, source, cost_usd_micros) VALUES ('u2', ?, 'admin', 'openai', 'gpt', 'chat', 700000)").run(nowSec);
	await assert.rejects(
		() => app.assertAiBudgetAvailable(envWithBudgets, "admin", now),
		(err) => err instanceof app.AiBudgetExceededError && err.scope === "global_daily",
	);

	// Test monthly cap on a clean month window
	sqlite.prepare("DELETE FROM ai_usage").run();
	const midMonth = new Date(Date.UTC(2026, 5, 15, 12, 0, 0));
	const earlierInMonthSec = Math.floor(Date.UTC(2026, 5, 10, 12, 0, 0) / 1000);
	sqlite.prepare("INSERT INTO ai_usage (id, created_at, user_id, provider, model, source, cost_usd_micros) VALUES ('u3', ?, 'unlimited_client', 'openai', 'gpt', 'chat', 1000000)").run(earlierInMonthSec);
	await assert.rejects(
		() => app.assertAiBudgetAvailable(envWithBudgets, "unlimited_client", midMonth),
		(err) => err instanceof app.AiBudgetExceededError && err.scope === "user_monthly",
	);
});

test("C-01: agent job retry enforces rate limit, respects dailyLimit, and preserves cumulative attempts", async (t) => {
	const { env, sqlite } = await setupDb(t);
	const token = await app.createSession(env, "admin");
	const nowSec = Math.floor(Date.now() / 1000);
	env.AGENT_QUEUE = { send: async () => undefined };
	sqlite.prepare("INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, subject, status, created_at) VALUES ('src1', 'admin', 'mb1', 'inbound', 'a@b.com', 'admin@example.com', 'Hi', 'received', ?)").run(nowSec);
	sqlite.prepare("INSERT INTO mailbox_agent_settings (mailbox_id, auto_draft_enabled, daily_limit, updated_at) VALUES ('mb1', 1, 5, ?)").run(nowSec);
	sqlite.prepare("INSERT INTO agent_jobs (id, mailbox_id, source_message_id, reviewer_user_id, status, attempts, next_attempt_at, created_at) VALUES ('aj1', 'mb1', 'src1', 'admin', 'failed', 3, ?, ?)").run(nowSec, nowSec);

	const res = await app.retryAgentJob(new Request("http://localhost/api/agent/jobs/aj1/retry", {
		method: "POST",
		headers: { cookie: `ep_session=${token}`, origin: "http://localhost" },
	}), { params: Promise.resolve({ id: "aj1" }) });
	assert.equal(res.status, 200);
	const row = sqlite.prepare("SELECT status, attempts FROM agent_jobs WHERE id = 'aj1'").get();
	assert.equal(row.status, "pending");
	assert.equal(row.attempts, 3); // NOT reset to 0!

	// When dailyLimit is reached (5 attempts), retry returns 429
	sqlite.prepare("UPDATE agent_jobs SET status = 'failed', attempts = 5 WHERE id = 'aj1'").run();
	const blocked = await app.retryAgentJob(new Request("http://localhost/api/agent/jobs/aj1/retry", {
		method: "POST",
		headers: { cookie: `ep_session=${token}`, origin: "http://localhost" },
	}), { params: Promise.resolve({ id: "aj1" }) });
	assert.equal(blocked.status, 429);
});

test("C-02: unlimited accounts are never blocked; limited clients are blocked past quota; raw-sweeper aborts stale attachment-uploads", async (t) => {
	const { env } = await setupDb(t);
	const db = app.getDb(env);

	// Unlimited admin (null) and explicit unlimited (0) are never blocked
	assert.equal((await app.checkUserStorageForAdditionalBytes(db, "admin", 50 * 1024 * 1024 * 1024)).allowed, true);
	assert.equal((await app.checkUserStorageForAdditionalBytes(db, "unlimited_client", 50 * 1024 * 1024 * 1024)).allowed, true);

	// Client with 1000 byte cap is allowed <= 1000 and blocked > 1000
	assert.equal((await app.checkUserStorageForAdditionalBytes(db, "client", 500)).allowed, true);
	assert.equal((await app.checkUserStorageForAdditionalBytes(db, "client", 1500)).allowed, false);

	// Sweeper aborts and deletes stale attachment-uploads/ manifests (>24h), keeps fresh ones
	const aborted = [];
	const deleted = [];
	const oldDate = new Date(Date.now() - 30 * 3600 * 1000);
	const freshDate = new Date(Date.now() - 2 * 3600 * 1000);
	const objects = [
		{ key: "attachment-uploads/client/upl_old.json", uploaded: oldDate },
		{ key: "attachment-uploads/client/upl_fresh.json", uploaded: freshDate },
	];
	env.BUCKET = {
		list: async ({ prefix }) => ({
			objects: prefix === "attachment-uploads/" ? objects : [],
			truncated: false,
		}),
		get: async (key) => key.includes("upl_old") ? { json: async () => ({ r2Key: "attachments/d1/att1/f.bin", uploadId: "mp_123" }) } : null,
		resumeMultipartUpload: (r2Key, uploadId) => ({ abort: async () => { aborted.push({ r2Key, uploadId }); } }),
		delete: async (k) => { deleted.push(k); },
	};
	await app.sweepOrphanedRawMail(env, new Date());
	assert.deepEqual(aborted, [{ r2Key: "attachments/d1/att1/f.bin", uploadId: "mp_123" }]);
	assert.deepEqual(deleted, ["attachment-uploads/client/upl_old.json"]);
});

test("A-05: exportMailboxToMboxStream streams multi-page mailboxes identically to exportMailboxToMbox", async (t) => {
	const { env, sqlite } = await setupDb(t);
	const baseSec = 1_700_000_000;
	// Insert 160 messages (spans 3 pages of 75), intentionally sharing timestamps to verify (createdAt, id) cursor tie-breaking
	const insert = sqlite.prepare("INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, subject, text_body, status, created_at) VALUES (?, 'admin', 'mb1', 'inbound', 's@example.com', 'admin@example.com', ?, ?, 'received', ?)");
	for (let i = 1; i <= 160; i++) {
		const id = `msg_${String(i).padStart(4, "0")}`;
		insert.run(id, `Subject ${i}`, `Body line ${i}`, baseSec + Math.floor(i / 5));
	}

	const stream = app.exportMailboxToMboxStream(env, "mb1", "admin");
	const streamedText = await new Response(stream).text();
	const stringText = await app.exportMailboxToMbox(env, "mb1", "admin");
	assert.equal(streamedText, stringText);
	assert.equal((streamedText.match(/^From MAILER-DAEMON /gm) ?? []).length, 160);
});

test("A-06: JMAP enforces filterToSql depth/node caps and maxObjectsInSet / maxObjectsInGet", async (t) => {
	const { env } = await setupDb(t);
	const accessible = new Set(["mb1"]);

	// Deep nesting (> 8) rejected
	let deep = { text: "hello" };
	for (let i = 0; i < 10; i++) deep = { operator: "AND", conditions: [deep] };
	assert.throws(() => app.filterToSql(deep, accessible, "admin"), /maximum depth/);

	// Too many conditions (> 64) rejected
	const wide = { operator: "OR", conditions: Array.from({ length: 70 }, () => ({ hasKeyword: "$seen" })) };
	assert.throws(() => app.filterToSql(wide, accessible, "admin"), /maximum of 64/);

	// Method bounds
	const ctx = { env, db: app.getDb(env), auth: { userId: "admin", scopes: ["jmap"] }, accountId: "admin", origin: "https://overmail.overmidia.com", createdIds: {} };
	const tooManyIds = Array.from({ length: 201 }, (_, i) => `id_${i}`);
	await assert.rejects(() => app.threadGet(ctx, { ids: tooManyIds }), /requestTooLarge|At most 200/);
	await assert.rejects(() => app.searchSnippetGet(ctx, { emailIds: tooManyIds }), /requestTooLarge|At most 200/);
	const tooManyCreates = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`c${i}`, {}]));
	await assert.rejects(() => app.emailSet(ctx, { create: tooManyCreates }), /requestTooLarge|At most 100/);
	await assert.rejects(() => app.emailSubmissionSet(ctx, { create: tooManyCreates }), /requestTooLarge|At most 100/);
});

test("C-01: AGENT_ENABLED=false disables agent availability and blocks chat/retry with 403", async (t) => {
	const { env } = await setupDb(t);
	const disabledEnv = { ...env, AGENT_ENABLED: "false" };
	globalThis.__mailflareNodeEnv = disabledEnv;

	assert.equal(app.isAgentEnabledByEnv(disabledEnv), false);
	assert.equal(await app.getAgentEnabled(disabledEnv), false);

	const chatRes = await app.postAgentChat(new Request("https://overmail.overmidia.com/api/agent/chat", {
		method: "POST",
		headers: { "Content-Type": "application/json", Origin: "https://overmail.overmidia.com" },
		body: JSON.stringify({ mailboxId: "mb1", text: "hi" }),
	}));
	assert.equal(chatRes.status, 403);

	const retryRes = await app.retryAgentJob(
		new Request("https://overmail.overmidia.com/api/agent/jobs/j1/retry", {
			method: "POST",
			headers: { Origin: "https://overmail.overmidia.com" },
		}),
		{ params: Promise.resolve({ id: "j1" }) },
	);
	assert.equal(retryRes.status, 403);
});
