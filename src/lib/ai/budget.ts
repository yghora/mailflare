import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { aiUsage } from "@/db/schema";

const USD_TO_MICROS = 1_000_000;
const DEFAULT_USER_DAILY_USD = 0.5;
const DEFAULT_USER_MONTHLY_USD = 5.0;
const DEFAULT_GLOBAL_DAILY_USD = 5.0;

export type AiBudgetScope = "user_daily" | "user_monthly" | "global_daily";

export class AiBudgetExceededError extends Error {
	readonly scope: AiBudgetScope;
	constructor(scope: AiBudgetScope, message: string) {
		super(message);
		this.name = "AiBudgetExceededError";
		this.scope = scope;
	}
}

function parseUsdMicros(raw: string | undefined, fallbackUsd: number): number {
	if (!raw) return Math.round(fallbackUsd * USD_TO_MICROS);
	const parsed = Number.parseFloat(raw.trim());
	if (!Number.isFinite(parsed) || parsed <= 0) return Math.round(fallbackUsd * USD_TO_MICROS);
	return Math.round(parsed * USD_TO_MICROS);
}

export function getAiBudgetsMicros(env: Partial<CloudflareEnv>) {
	return {
		userDailyMicros: parseUsdMicros(env.AI_DAILY_BUDGET_USD_USER, DEFAULT_USER_DAILY_USD),
		userMonthlyMicros: parseUsdMicros(env.AI_MONTHLY_BUDGET_USD_USER, DEFAULT_USER_MONTHLY_USD),
		globalDailyMicros: parseUsdMicros(env.AI_DAILY_BUDGET_USD_GLOBAL, DEFAULT_GLOBAL_DAILY_USD),
	};
}

function startOfUtcDay(now: Date): Date {
	const d = new Date(now);
	d.setUTCHours(0, 0, 0, 0);
	return d;
}

function startOfUtcMonth(now: Date): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

/**
 * Checks global daily, per-user daily, and per-user monthly USD spend ceilings
 * in `ai_usage` before invoking any LLM call (`streamText` / `generateText`).
 */
export async function assertAiBudgetAvailable(env: CloudflareEnv, userId: string, now = new Date()): Promise<void> {
	const db = getDb({ DB: env.DB_PRIMARY ?? env.DB });
	const { userDailyMicros, userMonthlyMicros, globalDailyMicros } = getAiBudgetsMicros(env);
	const dayStart = startOfUtcDay(now);
	const monthStart = startOfUtcMonth(now);

	const [globalRow] = await db
		.select({ total: sql<number>`coalesce(sum(${aiUsage.costUsdMicros}), 0)` })
		.from(aiUsage)
		.where(gte(aiUsage.createdAt, dayStart));
	if (Number(globalRow?.total ?? 0) >= globalDailyMicros) {
		throw new AiBudgetExceededError("global_daily", "Daily AI budget limit reached. Try again tomorrow.");
	}

	try {
		const [userDailyRow] = await db
			.select({ total: sql<number>`coalesce(sum(${aiUsage.costUsdMicros}), 0)` })
			.from(aiUsage)
			.where(and(eq(aiUsage.userId, userId), gte(aiUsage.createdAt, dayStart)));
		if (Number(userDailyRow?.total ?? 0) >= userDailyMicros) {
			throw new AiBudgetExceededError("user_daily", "Daily AI usage limit reached for this account. Try again tomorrow.");
		}

		const [userMonthlyRow] = await db
			.select({ total: sql<number>`coalesce(sum(${aiUsage.costUsdMicros}), 0)` })
			.from(aiUsage)
			.where(and(eq(aiUsage.userId, userId), gte(aiUsage.createdAt, monthStart)));
		if (Number(userMonthlyRow?.total ?? 0) >= userMonthlyMicros) {
			throw new AiBudgetExceededError("user_monthly", "Monthly AI usage limit reached for this account.");
		}
	} catch (error) {
		if (error instanceof AiBudgetExceededError) throw error;
		// Fallback gracefully if migration 0124 (`ai_usage.user_id`) has not yet been applied.
		console.warn("Per-user AI budget query skipped (ensure migration 0124 is applied)", error);
	}
}
