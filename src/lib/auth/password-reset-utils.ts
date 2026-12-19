import type { Translator } from "@/lib/i18n/utils";

export function escapeHtml(value: string): string {
	return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function buildPasswordResetEmail(
	t: Translator,
	{ email, appName, link, minutes }: { email: string; appName: string; link: string; minutes: number },
): { subject: string; text: string; html: string } {
	const safeApp = escapeHtml(appName || "Overmail");
	const safeEmail = escapeHtml(email);
	const safeLink = escapeHtml(link);
	const subject = t("auth.resetMail.subject", { appName: appName || "Overmail" });
	const introPlain = t("auth.resetMail.intro", { email, appName: appName || "Overmail" });
	const introHtml = t("auth.resetMail.intro", {
		email: `<strong style="color:#111827;">${safeEmail}</strong>`,
		appName: safeApp,
	});
	const instructions = escapeHtml(t("auth.resetMail.instructions", { minutes }));
	const ignore = t("auth.resetMail.ignore");
	const safeIgnore = escapeHtml(ignore);
	const ctaLabel = escapeHtml(t("auth.reset.setNew"));
	const isPt = /redefin|senha/i.test(`${subject} ${introPlain}`);
	const buttonText = isPt ? "Redefinir minha senha" : ctaLabel || "Reset my password";
	const expireBadge = isPt ? `Expira em ${minutes} minutos · Uso único` : `Expires in ${minutes} minutes · Single use`;
	const fallbackHint = isPt
		? "Se o botão acima não funcionar, copie e cole este link no navegador:"
		: "If the button above doesn't work, copy and paste this link into your browser:";

	const html = `<!DOCTYPE html>
<html lang="${isPt ? "pt-BR" : "en"}">
<head>
	<meta charset="utf-8" />
	<meta name="viewport" content="width=device-width,initial-scale=1" />
	<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f0f4f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;-webkit-font-smoothing:antialiased;">
	<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f0f4f9;padding:36px 16px;">
		<tr>
			<td align="center">
				<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#ffffff;border-radius:24px;border:1px solid #e5e7eb;overflow:hidden;box-shadow:0 12px 32px rgba(15,23,42,0.06);">
					<tr>
						<td style="padding:32px 32px 0 32px;">
							<table role="presentation" cellspacing="0" cellpadding="0" border="0">
								<tr>
									<td style="width:36px;height:36px;border-radius:10px;background-color:#E51923;text-align:center;vertical-align:middle;color:#ffffff;font-weight:700;font-size:18px;line-height:36px;">
										O
									</td>
									<td style="padding-left:10px;font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#111827;">
										${safeApp}
									</td>
								</tr>
							</table>
						</td>
					</tr>
					<tr>
						<td style="padding:24px 32px 28px 32px;">
							<h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:700;color:#111827;letter-spacing:-0.015em;">
								${escapeHtml(subject)}
							</h1>
							<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#374151;">
								${introHtml}
							</p>
							<p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#4b5563;">
								${instructions}
							</p>
							<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px 0;">
								<tr>
									<td align="center" style="border-radius:9999px;background-color:#E51923;">
										<a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 28px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:9999px;">
											${buttonText}
										</a>
									</td>
								</tr>
							</table>
							<p style="margin:0 0 22px 0;font-size:12px;font-weight:600;color:#6b7280;">
								${escapeHtml(expireBadge)}
							</p>
							<div style="padding:14px 16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;">
								<p style="margin:0 0 6px 0;font-size:12px;color:#6b7280;">
									${escapeHtml(fallbackHint)}
								</p>
								<p style="margin:0;font-size:12px;line-height:1.5;word-break:break-all;">
									<a href="${safeLink}" style="color:#E51923;text-decoration:underline;">${safeLink}</a>
								</p>
							</div>
						</td>
					</tr>
					<tr>
						<td style="padding:18px 32px 24px 32px;background-color:#f9fafb;border-top:1px solid #f3f4f6;">
							<p style="margin:0;font-size:12px;line-height:1.55;color:#6b7280;">
								${safeIgnore}
							</p>
						</td>
					</tr>
				</table>
			</td>
		</tr>
	</table>
</body>
</html>`;

	return {
		subject,
		text: [
			introPlain,
			"",
			t("auth.resetMail.instructions", { minutes }),
			link,
			"",
			ignore,
		].join("\n"),
		html,
	};
}

/**
 * The origin a reset link may point at. The link carries a live credential, so it must never come from
 * a header the requester controls. APP_URL wins. Without it, Workers still know their public origin
 * (the edge rejects other Host values), but the self-hosted server builds `request.url` from the Host
 * header, so there is no trusted origin and the caller must not send the mail.
 */
export function trustedResetOrigin(env: { APP_URL?: string; MAILFLARE_RUNTIME?: string }, requestUrl: string): string | null {
	const configured = env.APP_URL?.trim();
	if (configured) {
		try {
			return new URL(configured).origin;
		} catch {
			return null;
		}
	}
	if (env.MAILFLARE_RUNTIME === "node" || env.MAILFLARE_RUNTIME === "vercel") return null;
	return new URL(requestUrl).origin;
}
