import { authFetch, clearClientSessionToken, setClientSessionToken } from "@/lib/auth/client";
import { setAppBadgeCount } from "@/lib/push/app-badge";

/** Returns true when another signed-in account on this browser took over. */
export async function logoutClientSession(): Promise<boolean> {
	let switched = false;
	try {
		const response = await authFetch("/api/auth/logout", {
			method: "POST",
			redirectOnUnauthorized: false,
		});
		switched = Boolean(((await response.json().catch(() => null)) as { switched?: boolean } | null)?.switched);
	} catch {
		// Local logout must complete even when the server request is unavailable.
	} finally {
		clearClientSessionToken();
		setAppBadgeCount(0);
	}
	if (!switched) return false;
	setClientSessionToken();
	return true;
}
