import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { getDb } from "@/db";
import { authenticateApiKey, requireScope } from "@/lib/api/auth";
import { checkUserStorageForAdditionalBytes } from "@/lib/storage/quota";
import { sendEmailSchema } from "@/lib/validators";
import { sendEmail } from "@/lib/email/send";
import { SuppressedRecipientError, suppressedRecipientBody } from "@/lib/deliverability/suppression-utils";
import { decodeBase64Content } from "@/lib/email/attachments";
import { readJsonBody } from "@/lib/http/request";
import { PublicAppError, RequestBodyTooLargeError } from "@/lib/http/errors";
import { getSendErrorStatus } from "@/app/api/send/error-utils";

export async function POST(request: Request) {
	const env = getEnv();
	const auth = await authenticateApiKey(env, request.headers.get("authorization"));
	if (!auth || !requireScope(auth.scopes, "send")) {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	let body: unknown;
	try {
		body = await readJsonBody(request, 40 * 1024 * 1024);
	} catch (error) {
		const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
		return NextResponse.json({ error: "Invalid send request" }, { status });
	}
	const parsed = sendEmailSchema.safeParse(body);
	if (!parsed.success) {
		return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
	}
	if (auth.mailboxIds && !auth.mailboxIds.includes(parsed.data.mailboxId)) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}

	try {
		const { attachments, ...fields } = parsed.data;
		const decodedAttachments = attachments?.map((attachment) => ({
			filename: attachment.filename,
			type: attachment.type,
			content: decodeBase64Content(attachment.contentBase64),
			disposition: "attachment" as const,
		}));
		if (decodedAttachments?.length) {
			const attachmentBytes = decodedAttachments.reduce((sum, item) => sum + item.content.byteLength, 0);
			const quotaCheck = await checkUserStorageForAdditionalBytes(getDb(env), auth.userId, attachmentBytes);
			if (!quotaCheck.allowed) {
				return NextResponse.json(
					{ error: "Storage quota exceeded. Free up space before sending emails with attachments." },
					{ status: 413 },
				);
			}
		}
		const result = await sendEmail(env, {
			userId: auth.userId,
			...fields,
			publicOrigin: new URL(request.url).origin,
			attachments: decodedAttachments,
		});
		return NextResponse.json(result);
	} catch (err) {
		if (err instanceof SuppressedRecipientError) return NextResponse.json(suppressedRecipientBody(err), { status: 422 });
		if (err instanceof PublicAppError) return NextResponse.json({ error: err.message }, { status: err.status });
		const rawMessage = err instanceof Error ? err.message : "";
		const status = rawMessage ? getSendErrorStatus(rawMessage) : 500;
		if (status === 500) {
			console.error("v1 send failed", err);
			return NextResponse.json({ error: "Send failed" }, { status: 500 });
		}
		return NextResponse.json({ error: rawMessage }, { status });
	}
}
