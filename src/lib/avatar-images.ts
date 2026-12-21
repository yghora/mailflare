import { PublicAppError } from "@/lib/http/errors";

const MAX_STORED_AVATAR_SIZE = 1024 * 1024;
const MAX_PREVIEW_AVATAR_SIZE = 32 * 1024;
const STORED_AVATAR_TYPES = ["image/webp", "image/png", "image/jpeg"];

/** Verifies that raw file header bytes match the declared raster image MIME type. */
export function hasValidImageMagicBytes(bytes: Uint8Array, declaredType: string): boolean {
	if (declaredType === "image/png") {
		return bytes.length >= 8
			&& bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
			&& bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
	}
	if (declaredType === "image/jpeg") {
		return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
	}
	if (declaredType === "image/webp") {
		return bytes.length >= 12
			&& bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
			&& bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
	}
	if (declaredType === "image/gif") {
		return bytes.length >= 6
			&& bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
			&& (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61;
	}
	return false;
}

export function avatarPreviewKeyFor(key: string): string {
	return `${key}:preview`;
}

export function getOptimizedAvatarFiles(form: FormData): { full: File; preview: File } | null {
	const full = form.get("file");
	const preview = form.get("preview");
	if (!(full instanceof File) || !(preview instanceof File)) return null;
	if (!STORED_AVATAR_TYPES.includes(full.type) || !STORED_AVATAR_TYPES.includes(preview.type)) return null;
	if (!full.size || full.size > MAX_STORED_AVATAR_SIZE) return null;
	if (!preview.size || preview.size > MAX_PREVIEW_AVATAR_SIZE) return null;
	return { full, preview };
}

export async function storeAvatarImages(
	bucket: CloudflareEnv["BUCKET"],
	key: string,
	full: File,
	preview: File,
): Promise<void> {
	const [previewBuf, fullBuf] = await Promise.all([preview.arrayBuffer(), full.arrayBuffer()]);
	if (
		!hasValidImageMagicBytes(new Uint8Array(previewBuf), preview.type) ||
		!hasValidImageMagicBytes(new Uint8Array(fullBuf), full.type)
	) {
		throw new PublicAppError("Uploaded avatar is not a valid image", 400);
	}
	await bucket.put(avatarPreviewKeyFor(key), previewBuf, {
		httpMetadata: { contentType: preview.type },
	});
	await bucket.put(key, fullBuf, {
		httpMetadata: { contentType: full.type },
	});
}

export async function deleteAvatarImages(bucket: CloudflareEnv["BUCKET"], key: string): Promise<void> {
	await bucket.delete([key, avatarPreviewKeyFor(key)]);
}

export async function getAvatarImageResponse(
	request: Request,
	bucket: CloudflareEnv["BUCKET"],
	key: string,
): Promise<Response> {
	const url = new URL(request.url);
	const imageKey = url.searchParams.get("variant") === "preview" ? avatarPreviewKeyFor(key) : key;
	const object = await bucket.get(imageKey);
	if (!object) return new Response("Not found", { status: 404 });

	const headers = new Headers({
		"Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
		"X-Content-Type-Options": "nosniff",
		"Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox",
		// Uploads change the URL's version. Unversioned URLs refresh within five minutes
		// without an authenticated DB/storage round trip on every component remount.
		"Cache-Control": url.searchParams.has("v")
			? "private, max-age=31536000, immutable"
			: "private, max-age=300",
		// The same URL can resolve to different images after switching accounts.
		Vary: "Cookie, Authorization",
		ETag: object.httpEtag,
	});
	if (request.headers.get("If-None-Match") === object.httpEtag) {
		return new Response(null, { status: 304, headers });
	}
	return new Response(object.body, { headers });
}
