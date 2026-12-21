import { NextResponse } from "next/server";
import { assertPrimaryAdmin } from "@/lib/auth/admin";
import { requireUser } from "@/lib/auth/cookies";
import { getBranding, updateBranding } from "@/lib/branding/service";
import { getEnv } from "@/lib/cloudflare";
import { hasValidImageMagicBytes } from "@/lib/avatar-images";
import { PublicAppError, RequestBodyTooLargeError, toPublicErrorMessage } from "@/lib/http/errors";
import { readFormDataBody } from "@/lib/http/request";
import { BRANDING_ICON_TYPES, isBrandingIcon, MAX_BRANDING_ICON_SIZE } from "./utils";

export async function GET() {
	return NextResponse.json(await getBranding(getEnv()), {
		headers: { "Cache-Control": "no-store" },
	});
}

export async function PUT(request: Request) {
	const env = getEnv();
	try {
		assertPrimaryAdmin(await requireUser(env, request));
	} catch {
		return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	}

	let form: FormData;
	try {
		form = await readFormDataBody(request, 8 * 1024 * 1024);
	} catch (error) {
		const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
		return NextResponse.json({ error: status === 413 ? "Branding upload is too large" : "Expected multipart form data" }, { status });
	}
	const appName = String(form.get("appName") ?? "").trim();
	const iconValue = form.get("icon");
	if (!appName || appName.length > 60) {
		return NextResponse.json({ error: "App name must be between 1 and 60 characters" }, { status: 400 });
	}
	const icon = isBrandingIcon(iconValue) && iconValue.size > 0 ? iconValue : null;
	if (icon && !BRANDING_ICON_TYPES.includes(icon.type)) {
		return NextResponse.json({ error: "Use a PNG, JPEG, WebP, or GIF image" }, { status: 400 });
	}
	if (icon && icon.size > MAX_BRANDING_ICON_SIZE) {
		return NextResponse.json({ error: "Icon must be 2 MB or smaller" }, { status: 413 });
	}
	if (icon) {
		const header = new Uint8Array(await icon.slice(0, 16).arrayBuffer());
		if (!hasValidImageMagicBytes(header, icon.type)) {
			return NextResponse.json({ error: "Uploaded icon is not a valid image" }, { status: 400 });
		}
	}

	try {
		return NextResponse.json(await updateBranding(env, { appName, icon }));
	} catch (error) {
		if (error instanceof PublicAppError) {
			return NextResponse.json({ error: error.message }, { status: error.status });
		}
		const message = error instanceof Error ? error.message : "";
		if (/license is required/i.test(message)) {
			return NextResponse.json({ error: message }, { status: 403 });
		}
		console.error("Branding update failed", error);
		return NextResponse.json({ error: toPublicErrorMessage(error, "Unable to update branding") }, { status: 500 });
	}
}
