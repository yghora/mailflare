import { and, eq, exists, gte, isNull, lt, ne, not, or, sql } from "drizzle-orm";
import type { AnyColumn, SQL } from "drizzle-orm";
import { messageAttachments, messages } from "@/db/schema";
import { hasLabelNamed } from "@/lib/labels/conditions";
import { schemaDialect } from "@/db/dialect";
import { buildFtsMatch, parseSearchQuery, tokenizeSearchText } from "./query-utils";
import type { ParsedSearchQuery } from "./types";

/** `!` is the escape character because it needs no escaping itself in either SQL string syntax. */
const likePattern = (term: string) => `%${term.toLowerCase().replace(/[!%_]/g, "!$&")}%`;
/** A NULL column counts as empty text: otherwise `NOT (a OR b)` is NULL and a negated term hides the row. */
const contains = (column: SQL | AnyColumn, term: string) => sql`coalesce(lower(${column}), '') like ${likePattern(term)} escape '!'`;

/**
 * Text search for databases without FTS5 (PostgreSQL, MySQL): every term must appear as a substring of the
 * subject, an address or the body. It scans the mailbox's messages instead of using an index, which is the
 * documented trade-off of those dialects.
 */
function buildLikeConditions(parsed: ParsedSearchQuery): SQL[] {
	const conditions: SQL[] = [];
	for (const token of tokenizeSearchText(parsed.text)) {
		const match = or(
			contains(messages.subject, token.term),
			contains(messages.fromAddr, token.term),
			contains(messages.toAddr, token.term),
			contains(messages.ccAddr, token.term),
			contains(messages.textBody, token.term),
			and(sql`${messages.textBody} is null`, contains(messages.htmlBody, token.term)),
		)!;
		conditions.push(token.negate ? not(match) : match);
	}
	const column = (columns: Array<SQL | AnyColumn>, value: string | undefined) => {
		if (!value) return;
		for (const token of tokenizeSearchText(value)) conditions.push(or(...columns.map((c) => contains(c, token.term)))!);
	};
	column([messages.subject], parsed.subject);
	column([messages.fromAddr], parsed.from);
	column([messages.toAddr, messages.ccAddr], parsed.to);
	return conditions;
}

/**
 * Translate a search string into WHERE conditions on `messages`. Text goes to
 * the FTS5 index by rowid; everything else is a plain column predicate, so the
 * caller ANDs these with its own scope (mailbox access, folder, status).
 */
export function buildSearchConditions(raw: string, timeZone = "UTC"): SQL[] {
	const parsed = parseSearchQuery(raw, timeZone);
	const conditions: SQL[] = [];

	if (schemaDialect() === "sqlite") {
		const { match, exclude } = buildFtsMatch(parsed);
		if (match) {
			conditions.push(sql`${messages}.rowid IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ${match})`);
		} else if (exclude) {
			conditions.push(sql`${messages}.rowid NOT IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ${exclude})`);
		}
	} else {
		conditions.push(...buildLikeConditions(parsed));
	}
	if (parsed.hasAttachment) {
		conditions.push(
			exists(
				sql`(SELECT 1 FROM ${messageAttachments} WHERE ${messageAttachments.messageId} = ${messages.id} AND ${messageAttachments.disposition} = 'attachment')`,
			),
		);
	}
	if (parsed.read === "read") conditions.push(eq(messages.read, true));
	if (parsed.read === "unread") conditions.push(eq(messages.read, false));
	if (parsed.starred) conditions.push(eq(messages.starred, true));
	if (parsed.category === "promotions") conditions.push(eq(messages.category, "promotions"));
	if (parsed.category === "primary") conditions.push(or(isNull(messages.category), ne(messages.category, "promotions"))!);
	if (parsed.label) conditions.push(hasLabelNamed(parsed.label));
	if (parsed.after) conditions.push(gte(messages.createdAt, parsed.after));
	if (parsed.before) conditions.push(lt(messages.createdAt, parsed.before));

	return conditions.length ? [and(...conditions)!] : [];
}

const MAX_FTS_TOKENS = 8;

/**
 * Builds an FTS5 `MATCH` predicate on `messages_fts` for plain text or body search on SQLite/D1.
 * Returns `null` on non-SQLite dialects or when the term has no FTS-indexable tokens so callers
 * can fall back to `LIKE`.
 */
export function buildFtsTextCondition(term: string, scope: "all" | "body" = "all"): SQL | null {
	if (schemaDialect() !== "sqlite") return null;
	const tokens = tokenizeSearchText(term)
		.filter((token) => !token.negate)
		.slice(0, MAX_FTS_TOKENS)
		.map((token) => {
			const cleaned = token.term.replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
			if (!cleaned) return "";
			const quoted = `"${cleaned.replace(/"/g, '""')}"`;
			return token.phrase || cleaned.includes(" ") ? quoted : `${quoted}*`;
		})
		.filter(Boolean);
	if (tokens.length === 0) return null;
	const expr = tokens.join(" AND ");
	const match = scope === "body" ? `{text_body html_body} : (${expr})` : expr;
	return sql`${messages}.rowid IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ${match})`;
}
