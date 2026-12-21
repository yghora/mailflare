import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { agentJobs, mailboxAgentSettings } from "@/db/schema";
import { getEnv } from "@/lib/cloudflare";
import { getCurrentUser } from "@/lib/auth/cookies";
import { getMailboxAccessLevel } from "@/lib/mailboxes/access";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { allowAgentRequest } from "@/lib/agent/rate-limit";
import { isAgentEnabledByEnv } from "@/lib/agent/provider";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
	const env = getEnv();
	if (!isAgentEnabledByEnv(env)) return Response.json({ error: "AI assistant is disabled" }, { status: 403 });
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	if (!(await allowAgentRequest(env, `retry:${user.id}`))) return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
	const { id } = await params;
	const db = getDb(env);
	const [job] = await db.select().from(agentJobs).where(eq(agentJobs.id, id)).limit(1);
	if (!job || job.reviewerUserId !== user.id || !(await getMailboxAccessLevel(db, user, job.mailboxId))?.canSendOnBehalf) return Response.json({ error: "Job not found" }, { status: 404 });
	if (job.status !== "failed") return Response.json({ error: "Job cannot be retried" }, { status: 409 });

	const [settings] = await db.select({ dailyLimit: mailboxAgentSettings.dailyLimit }).from(mailboxAgentSettings).where(eq(mailboxAgentSettings.mailboxId, job.mailboxId)).limit(1);
	const since = new Date();
	since.setUTCHours(0, 0, 0, 0);
	const [usage] = await db.select({ count: sql<number>`coalesce(sum(${agentJobs.attempts}), 0)` }).from(agentJobs).where(and(eq(agentJobs.mailboxId, job.mailboxId), gte(agentJobs.createdAt, since)));
	if (settings && Number(usage?.count ?? 0) >= settings.dailyLimit) {
		return Response.json({ error: "Daily draft limit reached" }, { status: 429 });
	}

	// Preserve `attempts` so prior paid LLM runs remain counted toward the daily draft limit.
	await db.update(agentJobs).set({ status: "pending", nextAttemptAt: new Date(), leaseUntil: null, reason: null }).where(and(eq(agentJobs.id, id), eq(agentJobs.status, "failed")));
	await env.AGENT_QUEUE?.send({ kind: "agent.draft", jobId: id });
	return Response.json({ ok: true });
}
