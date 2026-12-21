"use client";

import * as Sentry from "@sentry/react";
import { useEffect } from "react";
import { sanitizeSentryBreadcrumb, sanitizeSentryEvent } from "@/lib/sentry/scrub";

let initializedDsn: string | null = null;

function resolveDsn(dsnProp?: string): string {
	const fromProp = dsnProp?.trim();
	if (fromProp) return fromProp;
	return process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() ?? "";
}

function ensureSentryInitialized(dsnProp?: string): void {
	if (typeof window === "undefined") return;
	const dsn = resolveDsn(dsnProp);
	const enabled = process.env.NODE_ENV === "production" && Boolean(dsn);
	if (!enabled || initializedDsn === dsn) return;

	initializedDsn = dsn;
	Sentry.init({
		dsn,
		enabled,
		environment: "production",
		// Error Monitoring ONLY — no Tracing, no Session Replay, and zero default PII
		// (@sentry/react v11 disables default PII; beforeSend & beforeBreadcrumb strip all cookies/forms/user data).
		tracesSampleRate: 0,
		replaysSessionSampleRate: 0,
		replaysOnErrorSampleRate: 0,
		integrations: (defaults) => [
			...defaults.filter(
				(integration) =>
					integration.name !== "BrowserTracing" &&
					integration.name !== "Replay" &&
					integration.name !== "ReplayCanvas",
			),
			Sentry.httpClientIntegration({
				failedRequestStatusCodes: [[500, 599]],
				failedRequestTargets: [/^\/api\//, /^https:\/\/overmail\.overmidia\.com\/api\//],
			}),
		],
		beforeBreadcrumb(breadcrumb) {
			return sanitizeSentryBreadcrumb(breadcrumb);
		},
		beforeSend(event) {
			return sanitizeSentryEvent(event);
		},
	});
}

function ErrorFallback() {
	return (
		<div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--background)] px-6 text-center text-[var(--foreground)]">
			<div className="max-w-md space-y-2">
				<h1 className="text-lg font-semibold">Ocorreu um erro inesperado</h1>
				<p className="text-sm text-neutral-500">
					Recarregue a página para continuar usando o Overmail.
				</p>
			</div>
			<button
				type="button"
				onClick={() => window.location.reload()}
				className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:opacity-90"
			>
				Recarregar página
			</button>
		</div>
	);
}

/**
 * Strictly client-side Sentry initializer + global React ErrorBoundary.
 * Never loaded in Worker API handlers or backend queues.
 */
export function SentryClientProvider({
	dsn,
	children,
}: {
	dsn?: string;
	children: React.ReactNode;
}) {
	// Initialize immediately on first client render so early unhandled errors are captured.
	ensureSentryInitialized(dsn);

	useEffect(() => {
		ensureSentryInitialized(dsn);
	}, [dsn]);

	return (
		<Sentry.ErrorBoundary fallback={<ErrorFallback />} showDialog={false}>
			{children}
		</Sentry.ErrorBoundary>
	);
}
