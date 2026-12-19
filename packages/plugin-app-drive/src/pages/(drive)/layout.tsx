"use client";

import Link from "next/link";
import clsx from "clsx";
import { SkipToContent } from "@mailflare/plugin-sdk/host/components/skip-to-content";
import { Suspense } from "react";
import { AuthGuard } from "@mailflare/plugin-sdk/host/components/auth/auth-guard";
import { useBranding } from "@mailflare/plugin-sdk/host/components/branding-provider";
import { ComposeProvider } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { FloatingComposer } from "@mailflare/plugin-sdk/host/components/compose/floating-composer";
import { useAssistantPanel } from "@mailflare/plugin-sdk/host/components/agent/use-assistant-panel";
import { AssistantOpenContext } from "@mailflare/plugin-sdk/host/components/agent/assistant-open-state";
import { SettingsModal } from "@mailflare/plugin-sdk/host/components/settings/settings-modal";
import { LicenseIndicator } from "@mailflare/plugin-sdk/host/components/license-indicator";
import { MailSearchProvider } from "@mailflare/plugin-sdk/host/components/mail-search/mail-search-context";
import { MailboxProvider } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { MailboxSelector } from "@mailflare/plugin-sdk/host/components/mailbox-selector";
import { SidebarAside, MobileMenuButton } from "@mailflare/plugin-sdk/host/components/sidebar-aside";
import { SidebarHeader } from "@mailflare/plugin-sdk/host/components/sidebar-header";
import { SidebarProvider, useSidebar } from "@mailflare/plugin-sdk/host/components/sidebar-state";
import { ShortcutsProvider } from "@mailflare/plugin-sdk/host/components/shortcuts";
import { GmailNavRail } from "@mailflare/plugin-sdk/host/components/gmail-nav-rail";
import { DriveNav } from "./drive-nav";
import { RouteTitle } from "@mailflare/plugin-sdk/host/components/route-title";
import { AppPageGate } from "@mailflare/plugin-sdk/host/plugins/app-page-gate";
import { RightAppsRail } from "@mailflare/plugin-sdk/host/components/right-apps-rail";
import { StorageQuotaBanner } from "@mailflare/plugin-sdk/host/components/storage-quota-banner";

function DriveFrame({ children }: { children: React.ReactNode }) {
	const branding = useBranding();
	const { mobile, minimal, toggle } = useSidebar();
	const assistant = useAssistantPanel();

	return (
		<div className="safe-area flex h-dvh w-full overflow-hidden bg-[#f6f8fc]">
			<SkipToContent />

			{/* Permanent 68px left Navigation Rail (never disappears when switching to Drive or Fotos) */}
			<Suspense fallback={<div className="hidden h-full w-[68px] shrink-0 bg-surface-subtle md:block" />}>
				<GmailNavRail />
			</Suspense>

			{/* Mobile slide-over drawer */}
			<SidebarAside className="md:hidden">
				<div className="flex h-full min-h-0 flex-col">
					<div className="shrink-0 px-3 pt-4"><SidebarHeader href="/inbox" /></div>
					<Suspense fallback={null}><DriveNav onNavigate={mobile ? toggle : undefined} /></Suspense>
				</div>
			</SidebarAside>

			{/* Right side: Fixed full-width top header + [Collapsible Drive Drawer | Main Content | RightAppsRail] */}
			<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
				<header className="flex h-16 w-full shrink-0 items-center gap-3 pr-4 md:pr-2 text-sm">
					<MobileMenuButton className="ml-2" />
					<div className="hidden w-[220px] shrink-0 items-center pl-3 md:flex">
						<Link href="/inbox" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
							<img src={branding.iconUrl} height={32} width={32} alt="" className="h-8 w-8 shrink-0 object-contain" />
							<span className="whitespace-nowrap text-[21px] font-semibold tracking-[-0.015em] text-neutral-800">
								{branding.appName}
							</span>
						</Link>
					</div>
					<div id="drive-header-slot" className="flex min-w-0 flex-1 items-center" />
					<LicenseIndicator />
					<div className="flex shrink-0 items-center gap-1">
						<Suspense fallback={null}><SettingsModal /></Suspense>
						{assistant.button}
						<MailboxSelector />
					</div>
				</header>

				<StorageQuotaBanner />

				<div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
					{/* Desktop collapsible Drive sidebar aligned with Email's 232px column */}
					<div
						aria-hidden={minimal || undefined}
						inert={minimal || undefined}
						className={clsx(
							"hidden h-full shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none md:block",
							minimal ? "w-0 opacity-0 pointer-events-none" : "w-[232px] opacity-100",
						)}
					>
						<div className="h-full w-[232px]">
							<Suspense fallback={null}><DriveNav /></Suspense>
						</div>
					</div>

					<AssistantOpenContext.Provider value={assistant.visible}>
						<main
							id="main-content"
							tabIndex={-1}
							className={clsx("focus:outline-none min-h-0 min-w-0 flex-1 overflow-hidden", minimal && "md:pl-2")}
							aria-hidden={assistant.covering}
							inert={assistant.covering}
						>
							<AppPageGate app="app-drive">{children}</AppPageGate>
						</main>
					</AssistantOpenContext.Provider>
					{assistant.panel}
					<RightAppsRail />
				</div>
			</div>
			<FloatingComposer />
		</div>
	);
}

export default function DriveLayout({ children }: { children: React.ReactNode }) {
	return (
		<AuthGuard requireFeature="drive">
			<SidebarProvider expandedWidth={232} mobileOverlay>
				<MailboxProvider>
					<ComposeProvider>
						<MailSearchProvider>
							<ShortcutsProvider>
								<RouteTitle />
								<DriveFrame>{children}</DriveFrame>
							</ShortcutsProvider>
						</MailSearchProvider>
					</ComposeProvider>
				</MailboxProvider>
			</SidebarProvider>
		</AuthGuard>
	);
}
