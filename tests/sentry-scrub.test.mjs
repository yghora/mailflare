import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "./helpers/real-db.mjs";

const { app } = await loadApp("sentry-scrub", `
	export { sanitizeSentryBreadcrumb, sanitizeSentryEvent, scrubUrlQuery } from "./src/lib/sentry/scrub.ts";
`);

test("Sentry beforeSend strips cookies, request data, sensitive headers, query tokens, user PII, and email fields", () => {
	const raw = {
		request: {
			url: "https://overmail.overmidia.com/reset-password?token=secret123&lang=pt-BR",
			query_string: "token=secret123&page=1",
			data: { subject: "Confidencial", textBody: "Corpo do e-mail", password: "123" },
			cookies: { ep_session: "sess-secret", ep_trusted_device: "td-secret" },
			headers: {
				Cookie: "ep_session=sess-secret",
				Authorization: "Bearer supersecret",
				"X-Api-Key": "mfk_123",
				"User-Agent": "Mozilla/5.0",
			},
		},
		user: { id: "u1", email: "cliente@empresa.com", ip_address: "203.0.113.1" },
		extra: {
			subject: "Contrato sigiloso",
			htmlBody: "<p>Dados privados</p>",
			totpSecret: "JBSWY3DPEHPK3PXP",
			safeFlag: true,
		},
		contexts: {
			response: {
				status_code: 500,
				data: "{\"body\":\"conteudo privado\"}",
				cookies: { ep_session: "sess-secret" },
				headers: {
					"Set-Cookie": "ep_session=new; HttpOnly",
					"Content-Type": "application/json",
				},
			},
		},
		breadcrumbs: [
			{ category: "ui.input", message: "input#subject", data: { value: "Assunto secreto" } },
			{ category: "fetch", data: { url: "https://overmail.overmidia.com/api/reset?token=abc&ok=1", request_body: "{\"password\":\"123\"}" } },
			{ category: "ui.click", message: 'input[name="pass"][value="MinhaSenha"]' },
		],
	};

	const scrubbed = app.sanitizeSentryEvent(raw);
	assert.equal("data" in scrubbed.request, false);
	assert.equal("cookies" in scrubbed.request, false);
	assert.equal(scrubbed.request.url, "https://overmail.overmidia.com/reset-password?token=%5BFiltered%5D&lang=pt-BR");
	assert.equal(scrubbed.request.query_string, "token=%5BFiltered%5D&page=1");
	assert.deepEqual(scrubbed.request.headers, { "User-Agent": "Mozilla/5.0" });
	assert.equal(scrubbed.user, undefined);
	assert.equal(scrubbed.extra.subject, "[Filtered]");
	assert.equal(scrubbed.extra.htmlBody, "[Filtered]");
	assert.equal(scrubbed.extra.totpSecret, "[Filtered]");
	assert.equal(scrubbed.extra.safeFlag, true);
	assert.equal(scrubbed.contexts.response.status_code, 500);
	assert.equal("data" in scrubbed.contexts.response, false);
	assert.equal("cookies" in scrubbed.contexts.response, false);
	assert.deepEqual(scrubbed.contexts.response.headers, { "Content-Type": "application/json" });

	// ui.input breadcrumb dropped completely; fetch breadcrumb stripped of body & query token; ui.click value masked
	assert.equal(scrubbed.breadcrumbs.length, 2);
	assert.equal(scrubbed.breadcrumbs[0].category, "fetch");
	assert.equal("request_body" in scrubbed.breadcrumbs[0].data, false);
	assert.equal(scrubbed.breadcrumbs[0].data.url, "https://overmail.overmidia.com/api/reset?token=%5BFiltered%5D&ok=1");
	assert.equal(scrubbed.breadcrumbs[1].message, 'input[name="pass"][value="[Filtered]"]');
});
