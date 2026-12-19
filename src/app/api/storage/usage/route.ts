import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/cookies";
import { getEnv } from "@/lib/cloudflare";
import { getUserStorageUsage } from "@/lib/storage/quota";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
	const env = getEnv();
	let user: Awaited<ReturnType<typeof requireUser>>;
	try {
		user = await requireUser(env, request);
	} catch {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	const db = getDb(env);
	const usage = await getUserStorageUsage(db, user);

	return NextResponse.json(usage, {
		headers: { "Cache-Control": "private, max-age=30" },
	});
}
