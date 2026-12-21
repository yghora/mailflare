"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConfirmDialogHost } from "@/components/ui/confirm-dialog";
import { LoginMorphHost } from "@/components/auth/login-morph-host";
import { SentryClientProvider } from "@/components/sentry-client";
import { useEffect, useState } from "react";
import { clearMailboxClientState } from "@/components/mailbox-provider-utils";
import { BrandingProvider } from "@/components/branding-provider";
import type { Branding } from "@/lib/branding/types";
import { NewMessagePopup } from "@/components/new-message-popup";
import { PwaServiceWorker } from "@/components/pwa-service-worker";
import { ThemeSync } from "@/components/theme-sync";
import { useMessagePolling } from "@/hooks/use-message-polling";
import { clearMessageClientState } from "@/hooks/utils";
import { clearMessageDetailCache } from "@/lib/messages/detail-cache";
import { clearCurrentUserCache } from "@/hooks/use-current-user";
import { AUTH_SESSION_CHANGED_EVENT } from "@/lib/auth/client";
import type { AuthSessionChangedDetail } from "@/lib/auth/client-types";
import type { NewMessageEvent } from "@/hooks/message-realtime-types";
import { MASCOT_TEST_NOTIFICATION_EVENT } from "@/lib/mascot-notifier";

export function Providers({ children, initialBranding, sentryDsn }: { children: React.ReactNode; initialBranding?: Branding; sentryDsn?: string }) {
	const realtime = useMessagePolling();
	const [testNotification, setTestNotification] = useState<NewMessageEvent | null>(null);

	useEffect(() => {
		let clearTimer: number | null = null;
		function onTestNotification(event: Event) {
			const detail = (event as CustomEvent<NewMessageEvent>).detail;
			if (!detail) return;
			setTestNotification({ ...detail });
			if (clearTimer) window.clearTimeout(clearTimer);
			clearTimer = window.setTimeout(() => setTestNotification(null), 9_000);
		}
		window.addEventListener(MASCOT_TEST_NOTIFICATION_EVENT, onTestNotification);
		return () => {
			if (clearTimer) window.clearTimeout(clearTimer);
			window.removeEventListener(MASCOT_TEST_NOTIFICATION_EVENT, onTestNotification);
		};
	}, []);

	const [client] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					queries: {
						refetchOnMount: false,
						refetchOnReconnect: false,
						refetchOnWindowFocus: false,
						staleTime: 60_000,
					},
				},
			}),
	);

	useEffect(() => {
		function resetUserScopedState(event: Event) {
			client.clear();
			clearMailboxClientState();
			clearMessageClientState();
			clearMessageDetailCache();
			clearCurrentUserCache();
			// The dashboard layout outlives an account switch, so its all-mailbox counts (the app badge) would keep the old account's number.
			if ((event as CustomEvent<AuthSessionChangedDetail>).detail?.authenticated) {
				window.dispatchEvent(new Event("mailflare:message-counts-changed"));
			}
		}

		window.addEventListener(AUTH_SESSION_CHANGED_EVENT, resetUserScopedState);
		return () => window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, resetUserScopedState);
	}, [client]);

	const activeNotification = testNotification ?? realtime.notification;
	const dismissActiveNotification = () => {
		if (testNotification) {
			setTestNotification(null);
		} else {
			realtime.dismissNotification();
		}
	};

	return (
		<SentryClientProvider dsn={sentryDsn}>
			<QueryClientProvider client={client}>
				<BrandingProvider initialBranding={initialBranding}>
					<PwaServiceWorker />
					{children}
					<ThemeSync />
					<LoginMorphHost />
					<ConfirmDialogHost />
					<div role="status" aria-live="polite">
						{activeNotification && (
							<NewMessagePopup
								notification={activeNotification}
								onDismiss={dismissActiveNotification}
							/>
						)}
					</div>
				</BrandingProvider>
			</QueryClientProvider>
		</SentryClientProvider>
	);
}
