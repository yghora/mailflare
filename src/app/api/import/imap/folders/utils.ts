import type { ImapImportInput } from "@/lib/import/imap-types";
import type { ImapFolderListRequest } from "./types";

const ALLOWED_IMAP_PORTS = new Set([993, 143]);

export function parseImapFolderListRequest(input: ImapFolderListRequest): Omit<ImapImportInput, "folder" | "limit" | "offset"> {
	const host = input.host?.trim() ?? "";
	const port = Number(input.port ?? 993);
	const username = input.username?.trim() ?? "";
	const password = input.password ?? "";

	if (!host) throw new Error("IMAP host is required");
	if (!Number.isInteger(port) || !ALLOWED_IMAP_PORTS.has(port)) throw new Error("IMAP port must be 993 or 143");
	if (!username || !password) throw new Error("IMAP username and password are required");

	return {
		host,
		port,
		secure: input.secure ?? port === 993,
		username,
		password,
	};
}
