import { and, count, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { newId } from "@/lib/ids";
import { getAuthActivityMetadata } from "./activity";

/**
 * Per-account failed password throttling for `/api/auth/device` (which skips Turnstile
 * for native JMAP/mobile client compatibility). Limits failed attempts across all IPs
 * using the existing `audit_logs` table (no schema migration required).
 */
const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MINUTES = 15;
const FAILED_ACTION = "auth.device_login_failed";

export async function isDeviceLoginAccountLocked(env: CloudflareEnv, userId: string): Promise<boolean> {
	const db = getDb({ DB: env.DB_PRIMARY ?? env.DB });
	const since = new Date(Date.now() - WINDOW_MINUTES * 60 * 1000);
	const [row] = await db
		.select({ attempts: count() })
		.from(auditLogs)
		.where(and(eq(auditLogs.targetUserId, userId), eq(auditLogs.action, FAILED_ACTION), gt(auditLogs.createdAt, since)));
	return (row?.attempts ?? 0) >= MAX_FAILED_ATTEMPTS;
}

export async function recordFailedDeviceLoginAttempt(env: CloudflareEnv, userId: string, request: Request): Promise<void> {
	await getDb(env).insert(auditLogs).values({
		id: newId("aud"),
		targetUserId: userId,
		action: FAILED_ACTION,
		metadata: JSON.stringify(getAuthActivityMetadata(request)),
	});
}

export async function clearFailedDeviceLoginAttempts(env: CloudflareEnv, userId: string): Promise<void> {
	const since = new Date(Date.now() - WINDOW_MINUTES * 60 * 1000);
	await getDb(env)
		.delete(auditLogs)
		.where(and(eq(auditLogs.targetUserId, userId), eq(auditLogs.action, FAILED_ACTION), gt(auditLogs.createdAt, since)));
}
