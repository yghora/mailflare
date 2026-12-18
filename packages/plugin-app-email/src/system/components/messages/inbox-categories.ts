import type { Message } from "@mailflare/plugin-sdk/host/hooks/types";

export type InboxTabId = "primary" | "promotions" | "social" | "updates";

export const INBOX_TABS: readonly InboxTabId[] = ["primary", "promotions", "social", "updates"];

const SOCIAL_DOMAINS = [
	"instagram.com",
	"facebookmail.com",
	"facebook.com",
	"meta.com",
	"linkedin.com",
	"twitter.com",
	"x.com",
	"tiktok.com",
	"youtube.com",
	"discord.com",
	"discordapp.com",
	"reddit.com",
	"redditmail.com",
	"pinterest.com",
	"threads.net",
	"twitch.tv",
	"snapchat.com",
	"whatsapp.com",
	"telegram.org",
	"meetup.com",
	"strava.com",
	"behance.net",
	"dribbble.com",
	"tumblr.com",
	"quora.com",
];

const UPDATES_DOMAINS = [
	// Banks, payments & fintech (BR & global)
	"nubank.com.br",
	"inter.co",
	"bancointer.com.br",
	"itau.com.br",
	"bradesco.com.br",
	"santander.com.br",
	"bb.com.br",
	"caixa.gov.br",
	"mercadopago.com",
	"mercadopago.com.br",
	"mercadolivre.com.br",
	"pagseguro.com.br",
	"pagbank.com.br",
	"picpay.com",
	"c6bank.com.br",
	"btgpactual.com",
	"stone.com.br",
	"asaas.com",
	"stripe.com",
	"paypal.com",
	"wise.com",
	"cielo.com.br",
	"hotmart.com",
	"kiwify.com.br",
	"eduzz.com",
	// Cloud, dev, hosting & account security
	"github.com",
	"gitlab.com",
	"cloudflare.com",
	"vercel.com",
	"netlify.com",
	"amazonaws.com",
	"aws.amazon.com",
	"accounts.google.com",
	"payments-noreply@google.com",
	"workspace-noreply@google.com",
	"apple.com",
	"microsoft.com",
	"contabo.com",
	"cpanel.net",
	"resend.com",
	"openai.com",
	"anthropic.com",
	"figma.com",
	"notion.so",
	"makenotion.com",
	"linear.app",
	"slack.com",
	"zoom.us",
	"calendly.com",
	"squarespace.com",
	"godaddy.com",
	"registro.br",
	"hostgator.com.br",
	"locaweb.com.br",
	"correios.com.br",
];

const PROMO_DOMAINS = [
	"mailchimp.com",
	"mcsv.net",
	"sendgrid.net",
	"klaviyo.com",
	"rdstation.com.br",
	"hubspotemail.net",
	"activehosted.com",
	"brevo.com",
	"sendinblue.com",
	"constantcontact.com",
	"convertkit.com",
	"substack.com",
	"beehiiv.com",
	"mailerlite.com",
];

const SOCIAL_SUBJECT_RE = /\b(seguiu você|começou a seguir|curtiu|comentou|marcou você|mencionou você|nova conexão|convite para conectar|started following|liked your|commented on|mentioned you|tagged you|friend request|new follower)\b/i;

const UPDATES_SENDER_RE = /^(no-?reply|noreply|notificac(oes|ões|ao|ão)|alertas?|billing|faturamento|financeiro|security|seguranca|segurança|account|conta|support|suporte|cpanel|postmaster|mailer-daemon|updates?|notifications?)@/i;

const UPDATES_SUBJECT_RE = /\b(nota fiscal|nf-?e\b|fatura|boleto|comprovante|recibo|pagamento|chave pix|pix\b|pedido\s*#?|rastreio|rastreamento|entrega|código de verificação|codigo de verificacao|verificação em duas etapas|alerta de segurança|novo login|redefinição de senha|redefinir senha|confirmação de|confirmacao de|faturamento|vencimento|invoice|receipt|statement|billing|payment|security alert|verification code|two-factor|password reset|order #|order confirmation|shipped|delivery|configuração de cliente|cpanel)\b/i;

const PROMO_SENDER_RE = /^(newsletter|promo(coes|ções)?|ofertas?|marketing|novidades|deals?|news|shop|loja|store|campaign|comunicacao|comunicação)@/i;

const PROMO_SUBJECT_RE = /\b(% off|\d+%\s*de\s*desconto|desconto|cupom|oferta|promoção|promocao|black friday|liquidação|liquidacao|imperdível|imperdivel|últimas horas|ultimas horas|aproveite|newsletter|resumo semanal|weekly digest|flash sale|limited time|free shipping|frete grátis|frete gratis|compre agora|buy now|lançamento exclusivo)\b/i;

function extractEmail(raw: string | null | undefined): string {
	if (!raw) return "";
	const match = raw.match(/<([^>]+)>/);
	return (match ? match[1] : raw).trim().toLowerCase();
}

function extractDomain(email: string): string {
	const at = email.lastIndexOf("@");
	return at >= 0 ? email.slice(at + 1) : "";
}

function matchesDomainList(domain: string, list: readonly string[]): boolean {
	if (!domain) return false;
	return list.some((entry) => {
		if (entry.includes("@")) return false;
		return domain === entry || domain.endsWith(`.${entry}`);
	});
}

/**
 * Classifies an Inbox message into Gmail-style tabs:
 * - "primary" (Principal)
 * - "promotions" (Promoções)
 * - "social" (Social)
 * - "updates" (Atualizações)
 */
export function classifyInboxMessage(message: Message): InboxTabId {
	// Respect explicit manual override to Primary
	if (message.category === "primary") return "primary";

	const email = extractEmail(message.senderAddress || message.fromAddr);
	const domain = extractDomain(email);
	const fromText = `${message.fromAddr ?? ""} ${message.fromContactName ?? ""}`.toLowerCase();
	const subject = (message.subject ?? "").trim();
	const combinedText = `${subject} ${message.snippet ?? ""}`;

	// 1. Respect Overmail's built-in Promotions classifier
	if (message.category === "promotions") return "promotions";

	// 2. Social networks
	if (matchesDomainList(domain, SOCIAL_DOMAINS) || SOCIAL_SUBJECT_RE.test(subject)) {
		return "social";
	}

	// 3. Automated updates, banking, invoices, security, cloud/dev notifications
	if (
		matchesDomainList(domain, UPDATES_DOMAINS) ||
		UPDATES_DOMAINS.some((entry) => entry.includes("@") && email === entry) ||
		UPDATES_SUBJECT_RE.test(subject) ||
		(UPDATES_SENDER_RE.test(email) && !PROMO_SUBJECT_RE.test(combinedText)) ||
		/\bcpanel\b/i.test(fromText)
	) {
		return "updates";
	}

	// 4. Promotions, newsletters & marketing (List-Unsubscribe or marketing heuristics)
	if (
		message.hasUnsubscribe ||
		matchesDomainList(domain, PROMO_DOMAINS) ||
		PROMO_SENDER_RE.test(email) ||
		PROMO_SUBJECT_RE.test(combinedText)
	) {
		return "promotions";
	}

	return "primary";
}
