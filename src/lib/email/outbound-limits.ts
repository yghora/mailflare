import { and, count, eq, gt, isNotNull, ne } from "drizzle-orm";
import type { getDb } from "@/db";
import { messages, outboundJobs } from "@/db/schema";
import { splitEmailAddressList } from "@/lib/email/address";

export const DEFAULT_MAX_EMAILS_PER_HOUR = 30;
export const DEFAULT_MAX_RECIPIENTS_PER_DAY = 150;
export const DEFAULT_MAX_SCHEDULE_DAYS = 90;
export const DEFAULT_MAX_SCHEDULED_JOBS = 50;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type OutboundLimits = {
	maxEmailsPerHour: number;
	maxRecipientsPerDay: number;
	maxScheduleDays: number;
	maxScheduledJobs: number;
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
	if (!raw) return fallback;
	const parsed = Number.parseInt(raw.trim(), 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getOutboundLimits(env: Partial<CloudflareEnv>): OutboundLimits {
	return {
		maxEmailsPerHour: parsePositiveInt(env.OUTBOUND_MAX_EMAILS_PER_HOUR, DEFAULT_MAX_EMAILS_PER_HOUR),
		maxRecipientsPerDay: parsePositiveInt(env.OUTBOUND_MAX_RECIPIENTS_PER_DAY, DEFAULT_MAX_RECIPIENTS_PER_DAY),
		maxScheduleDays: parsePositiveInt(env.OUTBOUND_MAX_SCHEDULE_DAYS, DEFAULT_MAX_SCHEDULE_DAYS),
		maxScheduledJobs: parsePositiveInt(env.OUTBOUND_MAX_SCHEDULED_JOBS, DEFAULT_MAX_SCHEDULED_JOBS),
	};
}

/** Ensures a scheduled delivery does not sit beyond the configured maximum horizon. */
export function assertScheduleWithinHorizon(env: Partial<CloudflareEnv>, scheduledAt: Date): void {
	const { maxScheduleDays } = getOutboundLimits(env);
	const maxAllowedMs = Date.now() + maxScheduleDays * DAY_MS;
	if (scheduledAt.getTime() > maxAllowedMs) {
		throw new Error(`Scheduled time cannot be more than ${maxScheduleDays} days in the future`);
	}
}

function countRowRecipients(row: { toAddr: string | null; ccAddr: string | null; bccAddr: string | null }): number {
	return (
		splitEmailAddressList(row.toAddr ?? undefined).length +
		splitEmailAddressList(row.ccAddr ?? undefined).length +
		splitEmailAddressList(row.bccAddr ?? undefined).length
	);
}

/**
 * Enforces per-user outbound sending caps (emails/hour, recipients/24h, and concurrent
 * scheduled jobs) directly in D1 so limits apply consistently across `/api/send`,
 * `/api/v1/send`, and JMAP `EmailSubmission/set`.
 */
export async function assertOutboundSendLimits(
	env: Partial<CloudflareEnv>,
	db: ReturnType<typeof getDb>,
	input: { userId: string; recipientCount: number; isScheduled: boolean },
): Promise<void> {
	const limits = getOutboundLimits(env);
	const now = Date.now();
	const hourAgo = new Date(now - HOUR_MS);
	const dayAgo = new Date(now - DAY_MS);

	const [hourlyRow] = await db
		.select({ total: count() })
		.from(outboundJobs)
		.where(
			and(
				eq(outboundJobs.userId, input.userId),
				ne(outboundJobs.status, "failed"),
				gt(outboundJobs.createdAt, hourAgo),
			),
		);
	if ((hourlyRow?.total ?? 0) >= limits.maxEmailsPerHour) {
		throw new Error(`Outbound hourly email limit reached (${limits.maxEmailsPerHour}/hour). Try again later.`);
	}

	const dailyRows = await db
		.select({ toAddr: messages.toAddr, ccAddr: messages.ccAddr, bccAddr: messages.bccAddr })
		.from(messages)
		.where(
			and(
				eq(messages.userId, input.userId),
				eq(messages.direction, "outbound"),
				ne(messages.status, "draft"),
				ne(messages.status, "failed"),
				gt(messages.createdAt, dayAgo),
			),
		);
	const sentRecipientsToday = dailyRows.reduce((sum, row) => sum + countRowRecipients(row), 0);
	if (sentRecipientsToday + input.recipientCount > limits.maxRecipientsPerDay) {
		throw new Error(`Daily recipient limit reached (${limits.maxRecipientsPerDay}/day). Try again later.`);
	}

	if (input.isScheduled) {
		const [scheduledRow] = await db
			.select({ total: count() })
			.from(outboundJobs)
			.where(
				and(
					eq(outboundJobs.userId, input.userId),
					eq(outboundJobs.status, "queued"),
					isNotNull(outboundJobs.scheduledAt),
				),
			);
		if ((scheduledRow?.total ?? 0) >= limits.maxScheduledJobs) {
			throw new Error(`You can have at most ${limits.maxScheduledJobs} scheduled messages at a time`);
		}
	}
}

/** Reads the monotonic schedule version stored inside `outbound_jobs.payload` JSON (undefined for legacy jobs). */
export function extractScheduleVersion(payloadJson: string): string | undefined {
	try {
		const parsed = JSON.parse(payloadJson) as { scheduleVersion?: unknown };
		return typeof parsed.scheduleVersion === "string" && parsed.scheduleVersion.length > 0
			? parsed.scheduleVersion
			: undefined;
	} catch {
		return undefined;
	}
}

/** Returns a copy of `outbound_jobs.payload` JSON stamped with a fresh `scheduleVersion`. */
export function stampScheduleVersion(payloadJson: string, scheduleVersion: string): string {
	try {
		const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
		return JSON.stringify({ ...parsed, scheduleVersion });
	} catch {
		return payloadJson;
	}
}
