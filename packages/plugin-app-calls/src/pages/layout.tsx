"use client";

import { Suspense, useState, type ReactNode } from "react";
import { AuthGuard } from "@mailflare/plugin-sdk/host/components/auth/auth-guard";
import { useBranding } from "@mailflare/plugin-sdk/host/components/branding-provider";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { MailboxProvider } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { MailboxSelector } from "@mailflare/plugin-sdk/host/components/mailbox-selector";
import { SettingsModal } from "@mailflare/plugin-sdk/host/components/settings/settings-modal";
import { SidebarProvider } from "@mailflare/plugin-sdk/host/components/sidebar-state";
import { SkipToContent } from "@mailflare/plugin-sdk/host/components/skip-to-content";
import { GmailNavRail } from "@mailflare/plugin-sdk/host/components/gmail-nav-rail";
import { AppPageGate } from "@mailflare/plugin-sdk/host/plugins/app-page-gate";
import { RightAppsRail } from "@mailflare/plugin-sdk/host/components/right-apps-rail";

/** The installation's icon and name. The icon falls back to the default one if it cannot load. */
function Brand() {
	const branding = useBranding();
	const [failedUrl, setFailedUrl] = useState<string | null>(null);
	const src = failedUrl === branding.iconUrl ? "/icon-96.png" : branding.iconUrl;
	const { t } = useLanguage();
	return (
		<div className="flex min-w-0 items-center gap-2.5 pl-1">
			<img src={src} alt="" className="size-8 shrink-0 object-contain" onError={() => setFailedUrl(branding.iconUrl)} />
			<span className="truncate text-[21px] font-semibold tracking-[-0.015em] text-fg max-sm:hidden">{branding.appName}</span>
			<span aria-hidden="true" className="mx-1.5 h-3.5 w-px shrink-0 bg-line max-sm:hidden" />
			<h1 className="shrink-0 text-base text-fg">{t("videoCalls.page.title")}</h1>
		</div>
	);
}

/** The frame of the Calls page: permanent left rail, top header aligned with RightAppsRail, and page below. */
export default function VideoCallsLayout({ children }: { children: ReactNode }) {
	return (
		<AuthGuard>
			<SidebarProvider mobileOverlay>
				<MailboxProvider>
					<div className="safe-area flex h-dvh w-full overflow-hidden bg-[#f6f8fc]">
						<SkipToContent />
						<Suspense fallback={<div className="hidden h-full w-[68px] shrink-0 bg-surface-subtle md:block" />}>
							<GmailNavRail showMenuToggle={false} />
						</Suspense>
						<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
							<header className="flex h-16 w-full shrink-0 items-center justify-between gap-1 pl-3 pr-4 md:pr-2 text-sm">
								<Brand />
								<div className="flex shrink-0 items-center gap-1">
									{/* The Calls page puts its start button here. */}
									<div id="calls-header-slot" className="mr-2 empty:hidden" />
									<Suspense fallback={null}><SettingsModal /></Suspense>
									<MailboxSelector />
								</div>
							</header>
							<div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
								<main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 focus:outline-none">
									<AppPageGate app="app-calls">{children}</AppPageGate>
								</main>
								<RightAppsRail />
							</div>
						</div>
					</div>
				</MailboxProvider>
			</SidebarProvider>
		</AuthGuard>
	);
}
