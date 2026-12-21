#!/usr/bin/env node
/**
 * FTS5-safe Cloudflare D1 SQL exporter for Overmail off-site backups.
 *
 * Cloudflare's `wrangler d1 export` rejects databases containing virtual tables
 * such as FTS5 (`messages_fts`). This script reads the schema and all real
 * table rows through the Cloudflare D1 REST API, skips internal/shadow tables
 * (`_cf_*`, `sqlite_*`, `*_fts_*`), emits indexes + virtual tables + triggers,
 * and appends `INSERT INTO "<fts>"("<fts>") VALUES('rebuild');` so the dump is
 * 100% restorable in SQLite / D1.
 *
 * Required env:
 *   CLOUDFLARE_API_TOKEN
 *   CLOUDFLARE_ACCOUNT_ID
 * Optional env:
 *   OVERMAIL_D1_NAME (default: "mailflare")
 */
import { createWriteStream } from "node:fs";
import { once } from "node:events";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN?.trim();
const DB_NAME = (process.env.OVERMAIL_D1_NAME || "mailflare").trim();
const OUT_PATH = process.argv[2] || `/tmp/${DB_NAME}.sql`;

if (!ACCOUNT_ID || !API_TOKEN) {
	console.error("Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN");
	process.exit(1);
}

const API_BASE = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database`;

async function cfFetch(url, init = {}, attempt = 1) {
	const res = await fetch(url, {
		...init,
		headers: {
			Authorization: `Bearer ${API_TOKEN}`,
			"Content-Type": "application/json",
			...(init.headers || {}),
		},
		signal: AbortSignal.timeout(60_000),
	});
	const data = await res.json().catch(() => null);
	if (!res.ok || !data?.success) {
		const msg = data?.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") || `HTTP ${res.status}`;
		if (attempt < 4 && (res.status >= 500 || res.status === 429)) {
			await new Promise((r) => setTimeout(r, attempt * 2000));
			return cfFetch(url, init, attempt + 1);
		}
		throw new Error(`Cloudflare D1 API error: ${msg}`);
	}
	return data.result;
}

async function resolveDatabaseId(name) {
	const list = await cfFetch(`${API_BASE}?name=${encodeURIComponent(name)}`);
	const match = (list || []).find((d) => d.name === name);
	if (!match) throw new Error(`D1 database "${name}" not found in account`);
	return match.uuid;
}

async function queryD1(dbId, sql, params = []) {
	const results = await cfFetch(`${API_BASE}/${dbId}/query`, {
		method: "POST",
		body: JSON.stringify({ sql, params }),
	});
	const first = results?.[0];
	if (!first?.success) {
		throw new Error(`D1 query failed: ${sql}`);
	}
	return first.results || [];
}

function quoteIdent(name) {
	return `"${String(name).replace(/"/g, '""')}"`;
}

function sqlLiteral(val) {
	if (val === null || val === undefined) return "NULL";
	if (typeof val === "number") {
		return Number.isFinite(val) ? String(val) : "NULL";
	}
	if (typeof val === "boolean") {
		return val ? "1" : "0";
	}
	if (Array.isArray(val) && val.every((n) => typeof n === "number" && n >= 0 && n <= 255)) {
		const hex = Buffer.from(val).toString("hex");
		return `X'${hex}'`;
	}
	const s = String(val);
	if (s.includes("\0")) {
		return `CAST(X'${Buffer.from(s, "utf8").toString("hex")}' AS TEXT)`;
	}
	return `'${s.replace(/'/g, "''")}'`;
}

async function writeLine(stream, line) {
	if (!stream.write(`${line}\n`)) {
		await once(stream, "drain");
	}
}

async function main() {
	const dbId = await resolveDatabaseId(DB_NAME);
	console.log(`Resolved D1 database "${DB_NAME}" -> ${dbId}`);

	const master = await queryD1(
		dbId,
		`SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type, name;`,
	);

	const virtualTables = master.filter(
		(r) => r.type === "table" && /\bVIRTUAL\s+TABLE\b/i.test(r.sql),
	);
	const shadowPrefixes = virtualTables.map((vt) => `${vt.name}_`);
	const isShadowTable = (name) =>
		name.startsWith("_cf_") || shadowPrefixes.some((p) => name.startsWith(p));

	const realTables = master.filter(
		(r) => r.type === "table" && !/\bVIRTUAL\s+TABLE\b/i.test(r.sql) && !isShadowTable(r.name),
	);
	const indexes = master.filter((r) => r.type === "index" && !isShadowTable(r.tbl_name));
	const views = master.filter((r) => r.type === "view");
	const triggers = master.filter((r) => r.type === "trigger");

	console.log(
		`Schema discovered: ${realTables.length} tables, ${virtualTables.length} virtual tables, ${indexes.length} indexes, ${triggers.length} triggers`,
	);

	const out = createWriteStream(OUT_PATH, { encoding: "utf8" });
	await writeLine(out, `-- Overmail D1 Backup (${DB_NAME} / ${dbId})`);
	await writeLine(out, `-- Exported at ${new Date().toISOString()}`);
	await writeLine(out, "PRAGMA foreign_keys=OFF;");
	await writeLine(out, "");

	// 1. Table DDL
	for (const tbl of realTables) {
		await writeLine(out, `${tbl.sql.trim().replace(/;$/, "")};`);
	}
	await writeLine(out, "");

	// 2. Table Data
	let totalRows = 0;
	for (const tbl of realTables) {
		const qTable = quoteIdent(tbl.name);
		const withoutRowid = /\bWITHOUT\s+ROWID\b/i.test(tbl.sql);
		const colInfo = await queryD1(dbId, `PRAGMA table_info(${qTable});`);
		const cols = colInfo.map((c) => c.name);
		if (cols.length === 0) continue;

		const colListSql = cols.map(quoteIdent).join(", ");
		// Smaller pages for tables with large text/html payloads so D1 responses stay well under limits
		let batchSize = tbl.name === "messages" ? 20 : tbl.name === "drive_files" ? 100 : 250;
		let tableRows = 0;

		if (!withoutRowid) {
			let lastRowId = -1;
			while (true) {
				let rows;
				try {
					rows = await queryD1(
						dbId,
						`SELECT rowid AS __export_rowid, ${colListSql} FROM ${qTable} WHERE rowid > ? ORDER BY rowid ASC LIMIT ${batchSize};`,
						[lastRowId],
					);
				} catch (err) {
					if (batchSize > 1) {
						batchSize = Math.max(1, Math.floor(batchSize / 4));
						console.warn(`Reducing batch size for ${tbl.name} to ${batchSize}: ${err.message}`);
						continue;
					}
					throw err;
				}
				if (rows.length === 0) break;
				for (const row of rows) {
					lastRowId = Number(row.__export_rowid);
					const vals = cols.map((c) => sqlLiteral(row[c])).join(", ");
					await writeLine(out, `INSERT INTO ${qTable} (${colListSql}) VALUES (${vals});`);
					tableRows++;
				}
				if (rows.length < batchSize) break;
			}
		} else {
			let offset = 0;
			while (true) {
				const rows = await queryD1(
					dbId,
					`SELECT ${colListSql} FROM ${qTable} LIMIT ${batchSize} OFFSET ${offset};`,
				);
				if (rows.length === 0) break;
				for (const row of rows) {
					const vals = cols.map((c) => sqlLiteral(row[c])).join(", ");
					await writeLine(out, `INSERT INTO ${qTable} (${colListSql}) VALUES (${vals});`);
					tableRows++;
				}
				offset += rows.length;
				if (rows.length < batchSize) break;
			}
		}

		totalRows += tableRows;
		if (tableRows > 0) {
			console.log(`  ${tbl.name}: ${tableRows} rows`);
		}
	}

	await writeLine(out, "");
	// 3. Indexes, Views, Virtual Tables (FTS5), Triggers & FTS5 rebuild
	for (const idx of indexes) {
		await writeLine(out, `${idx.sql.trim().replace(/;$/, "")};`);
	}
	for (const vw of views) {
		await writeLine(out, `${vw.sql.trim().replace(/;$/, "")};`);
	}
	for (const vt of virtualTables) {
		await writeLine(out, `${vt.sql.trim().replace(/;$/, "")};`);
	}
	for (const tr of triggers) {
		await writeLine(out, `${tr.sql.trim().replace(/;$/, "")};`);
	}
	for (const vt of virtualTables) {
		const qVt = quoteIdent(vt.name);
		await writeLine(out, `INSERT INTO ${qVt}(${qVt}) VALUES('rebuild');`);
	}
	await writeLine(out, "PRAGMA foreign_keys=ON;");

	out.end();
	await once(out, "finish");
	console.log(`D1 export complete: ${realTables.length} tables, ${totalRows} total rows -> ${OUT_PATH}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
