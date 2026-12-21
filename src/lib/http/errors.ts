export class RequestBodyTooLargeError extends Error {}

/**
 * Error whose message is explicitly safe to expose to API callers.
 * Any other unexpected error must be logged server-side and returned with a generic message.
 */
export class PublicAppError extends Error {
	constructor(message: string, readonly status = 400) {
		super(message);
		this.name = "PublicAppError";
	}
}

export function toPublicErrorMessage(error: unknown, fallback: string): string {
	return error instanceof PublicAppError ? error.message : fallback;
}
