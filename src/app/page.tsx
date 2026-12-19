import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/cookies";
import { getEnv } from "@/lib/cloudflare";
import { getLandingPath } from "@/lib/apps/landing";
import { getHomeBranding } from "./home-server-utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
	const branding = await getHomeBranding();
	return {
		title: branding.appName,
		icons: { icon: branding.hasCustomIcon ? "/api/branding/icon" : "/icon-96.png" },
	};
}

export default async function HomePage() {
	const env = getEnv();
	const sessionUser = await getCurrentUser(env).catch(() => null);

	if (sessionUser && !sessionUser.disabled) {
		redirect(await getLandingPath(env, sessionUser));
	}

	redirect("/login");
}
