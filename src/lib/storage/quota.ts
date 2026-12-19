import { eq, inArray, or, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { driveItems, mailboxes, messageAttachments, messages, users } from "@/db/schema";

export const GIB = 1024 * 1024 * 1024;
export const DEFAULT_CLIENT_STORAGE_QUOTA_BYTES = 5 * GIB; // 5 GB padrão para clientes

export type StorageQuotaPreset = {
	/** Stored in users.storage_quota_bytes: 0 = Ilimitado, >0 = bytes exatos. */
	bytes: number;
	gb: number | null;
	labelPt: string;
	labelEn: string;
};

export const STORAGE_QUOTA_PRESETS: readonly StorageQuotaPreset[] = [
	{ bytes: 5 * GIB, gb: 5, labelPt: "5 GB (Padrão)", labelEn: "5 GB (Default)" },
	{ bytes: 10 * GIB, gb: 10, labelPt: "10 GB", labelEn: "10 GB" },
	{ bytes: 20 * GIB, gb: 20, labelPt: "20 GB", labelEn: "20 GB" },
	{ bytes: 50 * GIB, gb: 50, labelPt: "50 GB", labelEn: "50 GB" },
	{ bytes: 0, gb: null, labelPt: "Ilimitado", labelEn: "Unlimited" },
] as const;

export type QuotaUserLike = {
	id: string;
	role?: "admin" | "user" | string | null;
	isPrimaryAdmin?: boolean | null;
	storageQuotaBytes?: number | null;
};

/**
 * Resolves the effective storage cap in bytes for one user, or `null` when unlimited.
 * - `storageQuotaBytes === 0` => explicitly unlimited
 * - `storageQuotaBytes > 0` => explicit byte cap (5 GB, 10 GB, 20 GB, 50 GB, etc.)
 * - `storageQuotaBytes == null` => unlimited for Overmidia admins, 5 GB default for clients
 */
export function resolveUserStorageQuotaBytes(user: QuotaUserLike): number | null {
	if (typeof user.storageQuotaBytes === "number" && Number.isFinite(user.storageQuotaBytes)) {
		if (user.storageQuotaBytes === 0) return null;
		if (user.storageQuotaBytes > 0) return user.storageQuotaBytes;
	}
	if (user.isPrimaryAdmin || user.role === "admin") {
		return null;
	}
	return DEFAULT_CLIENT_STORAGE_QUOTA_BYTES;
}

/** Normalizes a user's stored quota value for Admin UI selects (0 = unlimited, >0 = bytes). */
export function normalizedQuotaSelectValue(user: Pick<QuotaUserLike, "role" | "isPrimaryAdmin" | "storageQuotaBytes">): number {
	const resolved = resolveUserStorageQuotaBytes({ id: "", ...user });
	return resolved === null ? 0 : resolved;
}

export type UserStorageUsage = {
	usedBytes: number;
	/** Effective cap in bytes, or 0 when unlimited (kept numeric for backwards compatibility). */
	quotaBytes: number;
	unlimited: boolean;
	percent: number;
	overQuota: boolean;
	nearQuota: boolean;
	breakdown: {
		emailsBytes: number;
		attachmentsBytes: number;
		driveBytes: number;
	};
};

export async function getUserStorageUsage(db: ReturnType<typeof getDb>, user: QuotaUserLike): Promise<UserStorageUsage> {
	const ownedMailboxes = await db
		.select({ id: mailboxes.id })
		.from(mailboxes)
		.where(eq(mailboxes.userId, user.id));

	const mailboxIds = ownedMailboxes.map((m) => m.id);
	const messageScope = mailboxIds.length > 0
		? or(eq(messages.userId, user.id), inArray(messages.mailboxId, mailboxIds))
		: eq(messages.userId, user.id);

	const [emailRow, attachmentRow, driveRow] = await Promise.all([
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
	]);

	const emailsBytes = Number(emailRow?.total ?? 0);
	const attachmentsBytes = Number(attachmentRow?.total ?? 0);
	const driveBytes = Number(driveRow?.total ?? 0);
	const usedBytes = Math.max(0, emailsBytes + attachmentsBytes + driveBytes);

	const resolvedLimit = resolveUserStorageQuotaBytes(user);
	const unlimited = resolvedLimit === null;
	const quotaBytes = unlimited ? 0 : resolvedLimit;
	const percent = !unlimited && quotaBytes > 0
		? Math.min(100, Number(((usedBytes / quotaBytes) * 100).toFixed(1)))
		: 0;
	const overQuota = !unlimited && quotaBytes > 0 && usedBytes >= quotaBytes;
	const nearQuota = !unlimited && !overQuota && percent >= 85;

	return {
		usedBytes,
		quotaBytes,
		unlimited,
		percent,
		overQuota,
		nearQuota,
		breakdown: {
			emailsBytes,
			attachmentsBytes,
			driveBytes,
		},
	};
}

export async function getUserStorageUsageById(db: ReturnType<typeof getDb>, userId: string): Promise<UserStorageUsage | null> {
	const [user] = await db
		.select({
			id: users.id,
			role: users.role,
			isPrimaryAdmin: users.isPrimaryAdmin,
			storageQuotaBytes: users.storageQuotaBytes,
		})
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);
	if (!user) return null;
	return getUserStorageUsage(db, user);
}

export async function checkUserStorageForAdditionalBytes(
	db: ReturnType<typeof getDb>,
	userId: string,
	additionalBytes: number,
): Promise<{ allowed: boolean; usage: UserStorageUsage | null }> {
	const usage = await getUserStorageUsageById(db, userId);
	if (!usage || usage.unlimited) return { allowed: true, usage };
	const extra = Math.max(0, Number.isFinite(additionalBytes) ? additionalBytes : 0);
	const allowed = !usage.overQuota && usage.usedBytes + extra <= usage.quotaBytes;
	return { allowed, usage };
}
