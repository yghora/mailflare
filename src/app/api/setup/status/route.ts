import { NextResponse } from "next/server";
import { hasAdminAccount } from "@/lib/auth/setup";
import { getEnv } from "@/lib/cloudflare";
import { getDomainPlatform } from "@/lib/domains/platform";
import { hasCloudflareCredentials } from "@/lib/runtime";
import { getPrimaryDomain } from "@/lib/user";
import { PublicAppError, toPublicErrorMessage } from "@/lib/http/errors";

export async function GET() {
	const env = getEnv();
	try {
		const [adminAccountExists, domain] = await Promise.all([
			hasAdminAccount(env),
			getPrimaryDomain(env),
		]);
		return NextResponse.json({
			hasAdminAccount: adminAccountExists,
			managesDns: hasCloudflareCredentials(env),
			// Only first-run setup needs it, so it is not published once an account exists.
			platform: adminAccountExists ? undefined : getDomainPlatform(env),
			hasPrimaryDomain: !!domain,
			primaryDomain: domain
				? { hostname: domain.hostname, sendingRequested: domain.sendingRequested }
				: null,
		}, {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		console.error("Setup status failed", error);
		const status = error instanceof PublicAppError ? error.status : 500;
		return NextResponse.json({ error: toPublicErrorMessage(error, "Could not load setup status") }, { status });
	}
}
