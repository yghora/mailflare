import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getEnv } from "@/lib/cloudflare";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { allowLoginAttempt } from "@/lib/auth/rate-limit";
import { readJsonBody } from "@/lib/http/request";
import { RequestBodyTooLargeError } from "@/lib/http/errors";
import { authError } from "@/lib/http/auth-error";
import { isForeignBrowserRequest } from "@/lib/auth/origin";

const checkEmailSchema = z.object({
	email: z.string().trim().toLowerCase().email().max(320),
});

export async function POST(request: Request) {
	const env = getEnv();
	if (isForeignBrowserRequest(request)) return authError("verification_failed", 403);

	let body: unknown;
	try {
		body = await readJsonBody(request, 8 * 1024);
	} catch (error) {
		const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
		return authError("invalid_request", status);
	}

	const parsed = checkEmailSchema.safeParse(body);
	if (!parsed.success) {
		return authError("invalid_request", 400);
	}

	if (!(await allowLoginAttempt(env, request))) {
		return authError("rate_limited", 429, { "Retry-After": "60" });
	}

	const db = getDb(env);
	const [user] = await db
		.select({
			id: users.id,
			name: users.name,
			disabled: users.disabled,
			deletedAt: users.deletedAt,
		})
		.from(users)
		.where(eq(users.email, parsed.data.email))
		.limit(1);

	const noStore = { headers: { "Cache-Control": "no-store" } };

	if (!user || user.deletedAt) {
		return NextResponse.json({ exists: false, disabled: false }, noStore);
	}

	if (user.disabled) {
		return NextResponse.json({ exists: true, disabled: true }, noStore);
	}

	return NextResponse.json(
		{
			exists: true,
			disabled: false,
			displayName: user.name?.trim() || null,
		},
		noStore,
	);
}
