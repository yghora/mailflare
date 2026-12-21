"use client";

import { getUserTimeZone } from "@/lib/time/utils";
import { clearUserTimeZonePreference } from "@/lib/time/client";
import type {
	AuthFetchOptions,
	AuthSessionChangedDetail,
	AuthSessionResponse,
} from "./client-types";

const LEGACY_SESSION_STORAGE_KEY = "mailflare-session-token";
// Non-secret client-side marker used strictly for cross-tab cache invalidation and realtime lifecycle.
// Actual authentication relies exclusively on the httpOnly `ep_session` cookie.
const SESSION_EPOCH_KEY = "mailflare-session-epoch";
export const AUTH_SESSION_CHANGED_EVENT = "mailflare:auth-session-changed";
export const AUTH_SESSION_HYDRATED_EVENT = "mailflare:auth-session-hydrated";

function purgeLegacySessionStorage(): void {
	if (typeof window === "undefined") return;
	try {
		localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
	} catch { /* private mode */ }
}

purgeLegacySessionStorage();

function createEpochMarker(): string {
	return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function dispatchAuthSessionChanged(authenticated: boolean): void {
	if (typeof window === "undefined") return;
	window.dispatchEvent(
		new CustomEvent<AuthSessionChangedDetail>(AUTH_SESSION_CHANGED_EVENT, {
			detail: { authenticated },
		}),
	);
}

/** Returns a non-secret client session epoch marker (never a real session token), or null when signed out. */
export function getClientSessionToken(): string | null {
	if (typeof window === "undefined") return null;
	try {
		return localStorage.getItem(SESSION_EPOCH_KEY);
	} catch {
		return null;
	}
}

/** Marks the browser session as active/changed using an opaque non-secret epoch marker. */
export function setClientSessionToken(_unused?: string): void {
	if (typeof window === "undefined") return;
	purgeLegacySessionStorage();
	const nextEpoch = createEpochMarker();
	try {
		localStorage.setItem(SESSION_EPOCH_KEY, nextEpoch);
	} catch { /* private mode */ }
	clearUserTimeZonePreference();
	dispatchAuthSessionChanged(true);
}

/**
 * Hydrates the non-secret client session marker when `/api/auth/me` confirms a live httpOnly cookie
 * (for example after upgrading from legacy storage or opening a fresh PWA session), without clearing
 * already-loaded user state.
 */
export function syncClientSessionEpoch(userId: string): void {
	if (typeof window === "undefined" || !userId) return;
	purgeLegacySessionStorage();
	try {
		const existing = localStorage.getItem(SESSION_EPOCH_KEY);
		if (!existing) {
			localStorage.setItem(SESSION_EPOCH_KEY, `u_${userId}`);
			window.dispatchEvent(new CustomEvent(AUTH_SESSION_HYDRATED_EVENT));
		}
	} catch { /* private mode */ }
}

export function clearClientSessionToken(): void {
	if (typeof window === "undefined") return;
	purgeLegacySessionStorage();
	try {
		localStorage.removeItem(SESSION_EPOCH_KEY);
	} catch { /* private mode */ }
	clearUserTimeZonePreference();
	dispatchAuthSessionChanged(false);
}

export function getAuthHeaders(headers?: HeadersInit): Headers {
	const nextHeaders = new Headers(headers);
	if (typeof window !== "undefined" && !nextHeaders.has("X-Time-Zone")) {
		nextHeaders.set("X-Time-Zone", getUserTimeZone());
	}
	return nextHeaders;
}

export async function authFetch(input: RequestInfo | URL, init: AuthFetchOptions = {}): Promise<Response> {
	const { redirectOnUnauthorized = true, headers, credentials, ...requestInit } = init;
	const response = await fetch(input, {
		...requestInit,
		credentials: credentials ?? "same-origin",
		headers: getAuthHeaders(headers),
	});

	if (response.status === 401 && redirectOnUnauthorized && typeof window !== "undefined") {
		clearClientSessionToken();
		window.location.assign("/login");
	}

	return response;
}

export async function persistAuthSession(response: Response): Promise<AuthSessionResponse> {
	const data = (await response.json()) as AuthSessionResponse;
	if (response.ok && data.ok && !data.mfaRequired) setClientSessionToken();
	return data;
}
