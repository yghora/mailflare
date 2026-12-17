import { eq, inArray, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { appSettings, driveItems, mailboxes, messageAttachments, messages } from "@/db/schema";
import { requireUser } from "@/lib/auth/cookies";
import { getEnv } from "@/lib/cloudflare";

export const dynamic = "force-dynamic";

const DEFAULT_STORAGE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

function resolveQuotaBytes(env: CloudflareEnv, dbLimit: number | null | undefined): number {
	if (typeof dbLimit === "number" && Number.isFinite(dbLimit) && dbLimit > 0) {
		return dbLimit;
	}
	const rawEnv = (env as unknown as Record<string, unknown>).STORAGE_QUOTA_BYTES;
	if (typeof rawEnv === "string" || typeof rawEnv === "number") {
		const parsed = Number(rawEnv);
		if (Number.isFinite(parsed) && parsed > 0) return parsed;
	}
	return DEFAULT_STORAGE_QUOTA_BYTES;
}

export async function GET(request: Request) {
	const env = getEnv();
	let user: Awaited<ReturnType<typeof requireUser>>;
	try {
		user = await requireUser(env, request);
	} catch {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	const db = getDb(env);

	const ownedMailboxes = await db
		.select({ id: mailboxes.id })
		.from(mailboxes)
		.where(eq(mailboxes.userId, user.id));

	const mailboxIds = ownedMailboxes.map((m) => m.id);
	const messageScope = mailboxIds.length > 0
		? or(eq(messages.userId, user.id), inArray(messages.mailboxId, mailboxIds))
		: eq(messages.userId, user.id);

	const [emailRow, attachmentRow, driveRow, settingsRow] = await Promise.all([
		db
			.select({
				total: sql<number>`coalesce(sum(coalesce(length(${messages.textBody}), 0) + coalesce(length(${messages.htmlBody}), 0) + coalesce(length(${messages.subject}), 0) + coalesce(length(${messages.snippet}), 0) + 512), 0)`,
			})
			.from(messages)
			.where(messageScope)
			.then((rows) => rows[0]),
		db
			.select({
				total: sql<number>`coalesce(sum(${messageAttachments.size}), 0)`,
			})
			.from(messageAttachments)
			.innerJoin(messages, eq(messageAttachments.messageId, messages.id))
			.where(messageScope)
			.then((rows) => rows[0]),
		db
			.select({
				total: sql<number>`coalesce(sum(${driveItems.size}), 0)`,
			})
			.from(driveItems)
			.where(eq(driveItems.ownerId, user.id))
			.then((rows) => rows[0]),
		db
			.select({ limit: appSettings.driveStorageLimitBytes })
			.from(appSettings)
			.where(eq(appSettings.id, "default"))
			.limit(1)
			.then((rows) => rows[0]),
	]);

	const emailsBytes = Number(emailRow?.total ?? 0);
	const attachmentsBytes = Number(attachmentRow?.total ?? 0);
	const driveBytes = Number(driveRow?.total ?? 0);
	const usedBytes = Math.max(0, emailsBytes + attachmentsBytes + driveBytes);
	const quotaBytes = resolveQuotaBytes(env, settingsRow?.limit);
	const percent = quotaBytes > 0 ? Math.min(100, Number(((usedBytes / quotaBytes) * 100).toFixed(1))) : 0;

	return NextResponse.json(
		{
			usedBytes,
			quotaBytes,
			percent,
			breakdown: {
				emailsBytes,
				attachmentsBytes,
				driveBytes,
			},
		},
		{ headers: { "Cache-Control": "private, max-age=30" } },
	);
}
