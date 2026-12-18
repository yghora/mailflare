import { getVisibleApps } from "./availability";
import { landingPath } from "./landing-utils";

/** The landing page for one account: always opens the email inbox first (skipping /launch). */
export async function getLandingPath(env: CloudflareEnv, user: { calendarEnabled?: boolean | null; driveEnabled?: boolean | null }): Promise<string> {
	try {
		const apps = (await getVisibleApps(env, user)).filter((app) => app.id !== "app-launcher");
		return landingPath(apps, "app-email");
	} catch {
		return "/inbox";
	}
}
