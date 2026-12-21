import { NextResponse } from "next/server";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { sendEmailSchema } from "@mailflare/plugin-sdk/host/lib/validators";
import { sendEmail } from "@mailflare/plugin-sdk/host/lib/email/send";
import { SuppressedRecipientError, suppressedRecipientBody } from "@mailflare/plugin-sdk/host/lib/deliverability/suppression-utils";
import { isPastSchedule, parseSendRequest } from "./utils";
import { PublicAppError, RequestBodyTooLargeError } from "@mailflare/plugin-sdk/host/lib/http/errors";
import { requestBodyLimit } from "@mailflare/plugin-sdk/host/lib/email/attachment-limits";
import { getOutboundAttachmentMaxMb } from "@mailflare/plugin-sdk/host/lib/email/attachment-policy";
import { getSendErrorStatus } from "@mailflare/plugin-sdk/host/app/api/send/error-utils";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { agentDraftMetadata, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { eq } from "drizzle-orm";
import { loadMessageAttachmentRefs } from "@mailflare/plugin-sdk/host/lib/email/attachments";
import { userOwnsDraft } from "../drafts/utils";
import { getRequestLocale } from "@mailflare/plugin-sdk/host/lib/i18n/server";
import { resolveUploadedRequest } from "@mailflare/plugin-sdk/host/lib/uploads/direct";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { checkUserStorageForAdditionalBytes } from "@mailflare/plugin-sdk/host/lib/storage/quota";

async function postHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	let input;
	try {
		const limit = requestBodyLimit(await getOutboundAttachmentMaxMb(env));
		input = await parseSendRequest(await resolveUploadedRequest(env, request, user.id, limit), limit);
	} catch (error) {
		const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
		return NextResponse.json({ error: "Invalid send request" }, { status });
	}
	const { attachments = [], draftId, ...fields } = input;
	const parsed = sendEmailSchema.omit({ attachments: true }).safeParse(fields);
	if (!parsed.success) {
		return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
	}

	if (isPastSchedule(parsed.data.scheduledAt)) {
		return NextResponse.json({ error: "Scheduled time has already passed" }, { status: 400 });
	}

	// Files already stored on the draft (a forwarded message's attachments) ride
	// along with whatever the composer uploaded in this request.
	if (draftId) {
		const db = getDb(env);
		const [draft] = await db.select().from(messages).where(eq(messages.id, draftId)).limit(1);
		if (!userOwnsDraft(draft, user.id)) {
			return NextResponse.json({ error: "Draft not found" }, { status: 404 });
		}
		const [agent] = await db.select({ draftId: agentDraftMetadata.draftId }).from(agentDraftMetadata).where(eq(agentDraftMetadata.draftId, draftId)).limit(1);
		if (agent) return NextResponse.json({ error: "Review and confirm this AI draft before sending" }, { status: 409 });
		attachments.push(...(await loadMessageAttachmentRefs(env, draftId)));
	}

	// Enforce per-user storage quota on outbound emails with attachments (plain emails & inbound keep working).
	if (attachments.length > 0) {
		const attachmentBytes = attachments.reduce((sum, item) => {
			const raw = item as { size?: number; content?: { byteLength?: number; length?: number } };
			const bytes = typeof raw.size === "number" ? raw.size : raw.content?.byteLength ?? raw.content?.length ?? 0;
			return sum + (Number.isFinite(bytes) ? bytes : 0);
		}, 0);
		const quotaCheck = await checkUserStorageForAdditionalBytes(getDb(env), user.id, attachmentBytes);
		if (!quotaCheck.allowed) {
			return NextResponse.json(
				{ error: "Armazenamento cheio. Não é possível enviar e-mails com anexo até liberar espaço ou aumentar o plano." },
				{ status: 413 },
			);
		}
	}

	try {
		const result = await sendEmail(env, {
			userId: user.id,
			...parsed.data,
			attachments,
			publicOrigin: new URL(request.url).origin,
			locale: await getRequestLocale(),
		});
		return NextResponse.json(result);
	} catch (err) {
		if (err instanceof SuppressedRecipientError) return NextResponse.json(suppressedRecipientBody(err), { status: 422 });
		if (err instanceof PublicAppError) return NextResponse.json({ error: err.message }, { status: err.status });
		const rawMessage = err instanceof Error ? err.message : "";
		const status = rawMessage ? getSendErrorStatus(rawMessage) : 500;
		if (status === 500) {
			console.error("Email send failed", err);
			return NextResponse.json({ error: "Send failed" }, { status: 500 });
		}
		return NextResponse.json({ error: rawMessage }, { status });
	}
}

export const POST = appGate("app-email", postHandler);
