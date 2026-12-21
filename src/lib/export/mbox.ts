import { and, asc, eq, gt, or } from "drizzle-orm";
import { getDb } from "@/db";
import { messages } from "@/db/schema";
import { draftsVisibleTo } from "@/lib/email/draft-access";

const MBOX_PAGE_SIZE = 75;

function escapeHeader(value: string | null): string {
	return (value ?? "").replace(/\r?\n/g, " ").trim();
}

function escapeMboxBody(value: string): string {
	// mboxrd: quote ">*From " lines so a reader can strip exactly one ">" back off.
	// The body follows a blank line, so its first line would start a new message too.
	return value.replace(/(^|\n)(>*From )/g, "$1>$2");
}

function getMboxFromLine(date: Date): string {
	return `From MAILER-DAEMON ${date.toUTCString()}`;
}

type ExportMessageRow = {
	id: string;
	fromAddr: string;
	toAddr: string;
	ccAddr: string | null;
	inReplyTo: string | null;
	references: string | null;
	subject: string | null;
	providerMessageId: string | null;
	direction: string;
	status: string;
	createdAt: Date;
	textBody: string | null;
	htmlBody: string | null;
};

function formatMboxRecord(message: ExportMessageRow): string {
	const date = new Date(message.createdAt);
	const body = message.htmlBody ?? message.textBody ?? "";
	const contentType = message.htmlBody ? "text/html" : "text/plain";
	return [
		getMboxFromLine(date),
		`Message-ID: ${escapeHeader(message.providerMessageId || `<${message.id}@mailflare.local>`)}`,
		`Date: ${date.toUTCString()}`,
		`From: ${escapeHeader(message.fromAddr)}`,
		`To: ${escapeHeader(message.toAddr)}`,
		...(message.ccAddr ? [`Cc: ${escapeHeader(message.ccAddr)}`] : []),
		...(message.inReplyTo ? [`In-Reply-To: <${escapeHeader(message.inReplyTo)}>`] : []),
		...(message.references
			? [`References: ${message.references.split(/\s+/).filter(Boolean).map((id) => `<${id}>`).join(" ")}`]
			: []),
		`Subject: ${escapeHeader(message.subject)}`,
		`X-Mailflare-Direction: ${escapeHeader(message.direction)}`,
		`X-Mailflare-Status: ${escapeHeader(message.status)}`,
		"MIME-Version: 1.0",
		`Content-Type: ${contentType}; charset=utf-8`,
		"Content-Transfer-Encoding: 8bit",
		"",
		escapeMboxBody(body),
		"",
	].join("\r\n");
}

async function fetchExportPage(
	db: ReturnType<typeof getDb>,
	mailboxId: string,
	userId: string,
	cursor: { createdAt: Date; id: string } | null,
): Promise<ExportMessageRow[]> {
	const baseCondition = and(eq(messages.mailboxId, mailboxId), draftsVisibleTo(userId));
	const condition = cursor
		? and(
			baseCondition,
			or(
				gt(messages.createdAt, cursor.createdAt),
				and(eq(messages.createdAt, cursor.createdAt), gt(messages.id, cursor.id)),
			),
		)
		: baseCondition;

	return db
		.select({
			id: messages.id,
			fromAddr: messages.fromAddr,
			toAddr: messages.toAddr,
			ccAddr: messages.ccAddr,
			inReplyTo: messages.inReplyTo,
			references: messages.references,
			subject: messages.subject,
			providerMessageId: messages.providerMessageId,
			direction: messages.direction,
			status: messages.status,
			createdAt: messages.createdAt,
			textBody: messages.textBody,
			htmlBody: messages.htmlBody,
		})
		.from(messages)
		.where(condition)
		.orderBy(asc(messages.createdAt), asc(messages.id))
		.limit(MBOX_PAGE_SIZE);
}

/**
 * Streams a mailbox export as mboxrd in cursor-paginated D1 chunks (75 messages/page)
 * so large mailboxes never exhaust the Cloudflare Worker's 128 MB isolate memory limit.
 */
export function exportMailboxToMboxStream(env: CloudflareEnv, mailboxId: string, userId: string): ReadableStream<Uint8Array> {
	const db = getDb(env);
	const encoder = new TextEncoder();
	let cursor: { createdAt: Date; id: string } | null = null;
	let first = true;

	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			const rows = await fetchExportPage(db, mailboxId, userId, cursor);
			if (rows.length === 0) {
				controller.close();
				return;
			}
			const chunk = rows.map((row) => formatMboxRecord(row)).join("\r\n");
			controller.enqueue(encoder.encode(first ? chunk : `\r\n${chunk}`));
			first = false;
			const last = rows[rows.length - 1];
			cursor = { createdAt: new Date(last.createdAt), id: last.id };
			if (rows.length < MBOX_PAGE_SIZE) {
				controller.close();
			}
		},
	});
}

/** `userId` is the exporting user: other users' drafts in a shared mailbox are left out. */
export async function exportMailboxToMbox(env: CloudflareEnv, mailboxId: string, userId: string): Promise<string> {
	const db = getDb(env);
	const parts: string[] = [];
	let cursor: { createdAt: Date; id: string } | null = null;
	while (true) {
		const rows = await fetchExportPage(db, mailboxId, userId, cursor);
		if (rows.length === 0) break;
		for (const row of rows) parts.push(formatMboxRecord(row));
		const last = rows[rows.length - 1];
		cursor = { createdAt: new Date(last.createdAt), id: last.id };
		if (rows.length < MBOX_PAGE_SIZE) break;
	}
	return parts.join("\r\n");
}
