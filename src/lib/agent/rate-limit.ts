export async function allowAgentRequest(env: CloudflareEnv, key: string) {
	if (!env.AGENT_RATE_LIMIT) {
		if (process.env.NODE_ENV === "production") {
			console.warn("Agent request refused: AGENT_RATE_LIMIT is not bound");
			return false;
		}
		return true;
	}
	try { return (await env.AGENT_RATE_LIMIT.limit({ key })).success; }
	catch { return false; }
}
