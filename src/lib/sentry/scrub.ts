const SENSITIVE_HEADER_KEYS = new Set([
	"cookie",
	"set-cookie",
	"authorization",
	"proxy-authorization",
	"x-api-key",
	"x-auth-token",
]);

const SENSITIVE_QUERY_KEYS = new Set([
	"token",
	"code",
	"password",
	"secret",
	"key",
	"signature",
	"s",
	"challenge",
	"session",
	"email",
]);

const SENSITIVE_FIELD_RE = /(ep_session|ep_trusted_device|cookie|authorization|subject|textbody|htmlbody|^body$|totpsecret|password|token|secret)/i;

/** Removes sensitive query parameters (e.g., reset tokens, call signatures) from a URL string. */
export function scrubUrlQuery(rawUrl: string): string {
	try {
		const isRelative = rawUrl.startsWith("/");
		const parsed = new URL(rawUrl, "https://overmail.invalid");
		let changed = false;
		for (const key of Array.from(parsed.searchParams.keys())) {
			if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase()) || SENSITIVE_FIELD_RE.test(key)) {
				parsed.searchParams.set(key, "[Filtered]");
				changed = true;
			}
		}
		if (!changed) return rawUrl;
		return isRelative ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.toString();
	} catch {
		return rawUrl.replace(/([?&])(token|code|password|secret|key|signature|s)=[^&#]*/gi, "$1$2=[Filtered]");
	}
}

function scrubRecord(value: unknown, depth = 0): unknown {
	if (depth > 4 || value === null || value === undefined) return value;
	if (Array.isArray(value)) return value.map((item) => scrubRecord(item, depth + 1));
	if (typeof value !== "object") return value;

	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
		if (SENSITIVE_FIELD_RE.test(k)) {
			out[k] = "[Filtered]";
		} else {
			out[k] = scrubRecord(v, depth + 1);
		}
	}
	return out;
}

export type MinimalBreadcrumb = {
	type?: string;
	category?: string;
	message?: string;
	data?: Record<string, unknown>;
};

/** Strips form input text, message content, and query tokens from breadcrumbs before Sentry stores them. */
export function sanitizeSentryBreadcrumb<T extends MinimalBreadcrumb>(breadcrumb: T): T | null {
	if (!breadcrumb) return null;
	// Drop raw input breadcrumbs completely so typed email subjects, bodies, or passwords never enter breadcrumbs.
	if (breadcrumb.category === "ui.input") return null;

	const next = { ...breadcrumb };
	if (next.data && typeof next.data === "object") {
		const cleaned: Record<string, unknown> = {};
		for (const [key, val] of Object.entries(next.data)) {
			const lower = key.toLowerCase();
			if (
				lower === "request_body" ||
				lower === "response_body" ||
				lower === "body" ||
				lower === "value" ||
				lower === "input" ||
				SENSITIVE_FIELD_RE.test(key)
			) {
				continue;
			}
			if ((lower === "url" || lower === "from" || lower === "to") && typeof val === "string") {
				cleaned[key] = scrubUrlQuery(val);
			} else {
				cleaned[key] = scrubRecord(val);
			}
		}
		next.data = cleaned;
	}
	if (next.category === "ui.click" && typeof next.message === "string") {
		// Keep only CSS selector / tag structure; drop any embedded quoted text content.
		next.message = next.message.replace(/\[value="[^"]*"\]/gi, "[value=\"[Filtered]\"]");
	}
	return next;
}

export type MinimalRequest = {
	url?: string;
	data?: unknown;
	cookies?: unknown;
	headers?: Record<string, string>;
	query_string?: unknown;
};

export type MinimalEvent = {
	request?: MinimalRequest;
	user?: unknown;
	breadcrumbs?: MinimalBreadcrumb[];
	extra?: Record<string, unknown>;
	contexts?: Record<string, unknown>;
};

/**
 * Defensive beforeSend scrubber: removes request bodies, cookies, sensitive headers,
 * query tokens, user PII, and any email/form field data before an event leaves the browser.
 */
export function sanitizeSentryEvent<T extends MinimalEvent>(event: T): T {
	const next = { ...event };

	if (next.request && typeof next.request === "object") {
		const req = { ...next.request };
		delete req.data;
		delete req.cookies;
		if (typeof req.url === "string") req.url = scrubUrlQuery(req.url);
		if (typeof req.query_string === "string") {
			req.query_string = scrubUrlQuery(`/?${req.query_string}`).replace(/^\/\?/, "");
		} else if (req.query_string && typeof req.query_string === "object") {
			req.query_string = scrubRecord(req.query_string);
		}
		if (req.headers && typeof req.headers === "object") {
			const safeHeaders: Record<string, string> = {};
			for (const [k, v] of Object.entries(req.headers)) {
				if (!SENSITIVE_HEADER_KEYS.has(k.toLowerCase())) {
					safeHeaders[k] = v;
				}
			}
			req.headers = safeHeaders;
		}
		next.request = req;
	}

	if (next.user && typeof next.user === "object") {
		delete next.user;
	}

	if (Array.isArray(next.breadcrumbs)) {
		next.breadcrumbs = next.breadcrumbs
			.map((crumb) => sanitizeSentryBreadcrumb(crumb))
			.filter((crumb): crumb is MinimalBreadcrumb => crumb !== null);
	}

	if (next.extra && typeof next.extra === "object") {
		next.extra = scrubRecord(next.extra) as Record<string, unknown>;
	}

	if (next.contexts && typeof next.contexts === "object") {
		const contexts = scrubRecord(next.contexts) as Record<string, unknown>;
		// HttpClient integration attaches response context for failed 5xx requests: strip cookies, body data, and sensitive headers.
		if (contexts.response && typeof contexts.response === "object" && !Array.isArray(contexts.response)) {
			const resp = { ...(contexts.response as Record<string, unknown>) };
			delete resp.data;
			delete resp.cookies;
			if (resp.headers && typeof resp.headers === "object" && !Array.isArray(resp.headers)) {
				const safeRespHeaders: Record<string, unknown> = {};
				for (const [k, v] of Object.entries(resp.headers as Record<string, unknown>)) {
					if (!SENSITIVE_HEADER_KEYS.has(k.toLowerCase())) {
						safeRespHeaders[k] = v;
					}
				}
				resp.headers = safeRespHeaders;
			}
			contexts.response = resp;
		}
		next.contexts = contexts;
	}

	return next;
}
