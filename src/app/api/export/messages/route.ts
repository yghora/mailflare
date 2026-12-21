import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/cookies";
import { getEnv } from "@/lib/cloudflare";
import { exportMailboxToMboxStream } from "@/lib/export/mbox";
import { getMailboxAccessLevel } from "@/lib/mailboxes/access";
import { getAttachmentContentDisposition } from "@/app/api/messages/[messageId]/attachments/[attachmentId]/utils";

export async function GET(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const url = new URL(request.url);
	const mailboxId = url.searchParams.get("mailboxId");
	if (!mailboxId) return NextResponse.json({ error: "Mailbox is required" }, { status: 400 });

	const access = await getMailboxAccessLevel(getDb(env), user, mailboxId);
	if (!access?.canRead) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}

	const mboxStream = exportMailboxToMboxStream(env, mailboxId, user.id);
	const address = `${access.mailbox.localPart}.mbox`;
	return new Response(mboxStream, {
		headers: {
			"Content-Type": "application/mbox; charset=utf-8",
			"Content-Disposition": getAttachmentContentDisposition(address, false),
			"X-Content-Type-Options": "nosniff",
			"Cache-Control": "no-store",
		},
	});
}
