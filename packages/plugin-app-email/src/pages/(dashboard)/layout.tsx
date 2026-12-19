"use client";

import Link from "next/link";
import { SkipToContent } from "@mailflare/plugin-sdk/host/components/skip-to-content";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useBranding } from "@mailflare/plugin-sdk/host/components/branding-provider";
import { AuthGuard } from "@mailflare/plugin-sdk/host/components/auth/auth-guard";
import { ComposeProvider } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { FloatingComposer } from "@mailflare/plugin-sdk/host/components/compose/floating-composer";
import { MailSearchInput } from "../../system/components/mail-search/mail-search-input";
import { MailSearchProvider } from "@mailflare/plugin-sdk/host/components/mail-search/mail-search-context";
import { MailboxProvider } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { MailboxSelector } from "@mailflare/plugin-sdk/host/components/mailbox-selector";
import { AgentPanel } from "@mailflare/plugin-sdk/host/components/agent/agent-panel";
import { AssistantButton } from "@mailflare/plugin-sdk/host/components/agent/use-assistant-panel";
import { AssistantOpenContext } from "@mailflare/plugin-sdk/host/components/agent/assistant-open-state";
import { DnsSkippedBanner } from "../../system/components/dns-skipped-banner";
import { LicenseIndicator } from "@mailflare/plugin-sdk/host/components/license-indicator";
import { DashboardNav } from "../../system/components/dashboard-nav";
import { GmailNavRail } from "../../system/components/gmail-nav-rail";
import { RightAppsRail } from "@mailflare/plugin-sdk/host/components/right-apps-rail";
import { StorageQuotaBanner } from "@mailflare/plugin-sdk/host/components/storage-quota-banner";
import { SidebarExpandedOverride, SidebarProvider, useSidebar } from "@mailflare/plugin-sdk/host/components/sidebar-state";
import { SidebarAside, MobileMenuButton } from "@mailflare/plugin-sdk/host/components/sidebar-aside";
import { ShortcutsProvider } from "@mailflare/plugin-sdk/host/components/shortcuts";
import clsx from "clsx";
import { usePathname } from "next/navigation";
import { useDashboardState } from "@mailflare/plugin-sdk/host/app/(dashboard)/dashboard-state";
import { useAssistantAvailability } from "@mailflare/plugin-sdk/host/app/(dashboard)/use-assistant-availability";
import { RouteTitle } from "@mailflare/plugin-sdk/host/components/route-title";
import { useAppBadge } from "../../system/hooks/use-app-badge";
import { UndoToasts } from "../../system/components/messages/undo-toasts";
import { AppToaster } from "@mailflare/plugin-sdk/host/components/app-toaster";
import { PromotionToast } from "../../system/components/messages/promotion-toast";
import { SettingsModal } from "@mailflare/plugin-sdk/host/components/settings/settings-modal";

function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const branding = useBranding();
  const { minimal } = useSidebar();
  const [flyoutOpen, setFlyoutOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  // Contacts is a list page like Mailboxes: gray page, white rows, no white panel.
  const listPage = pathname === "/contacts" || pathname.startsWith("/contacts/");
  const { assistantOpen, setAssistantOpen, assistantFullSize, setAssistantFullSize } = useDashboardState();
  const assistantEnabled = useAssistantAvailability();
  const assistantVisible = assistantEnabled === true && assistantOpen;
  useAppBadge();

  const cancelCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openFlyout = useCallback(() => {
    if (!minimal) return;
    cancelCloseTimer();
    setFlyoutOpen(true);
  }, [minimal, cancelCloseTimer]);

  const scheduleCloseFlyout = useCallback(() => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setFlyoutOpen(false);
      closeTimerRef.current = null;
    }, 180);
  }, [cancelCloseTimer]);

  useEffect(() => {
    if (!minimal) {
      cancelCloseTimer();
      setFlyoutOpen(false);
    }
  }, [minimal, cancelCloseTimer]);

  useEffect(() => cancelCloseTimer, [cancelCloseTimer]);

  useEffect(() => {
    if (assistantEnabled === false && (assistantOpen || assistantFullSize)) {
      setAssistantOpen(false);
      setAssistantFullSize(false);
    }
  }, [assistantEnabled, assistantOpen, assistantFullSize, setAssistantOpen, setAssistantFullSize]);

  const showFlyout = minimal && flyoutOpen;

  return (
    <div className="safe-area flex h-dvh w-full overflow-hidden bg-[#f6f8fc]">
      <SkipToContent />

      {/* 1. Fixed 68px Gmail-style Navigation Rail on desktop (☰ + Mail, Chamadas, Fotos, Drive) */}
      <Suspense fallback={<div className="hidden h-full w-[68px] shrink-0 bg-surface-subtle md:block" />}>
        <GmailNavRail onMailHoverStart={openFlyout} onMailHoverEnd={scheduleCloseFlyout} />
      </Suspense>

      {/* Mobile slide-over drawer (unchanged mobile behavior) */}
      <SidebarAside className="md:hidden">
        <div className="h-full">
          <DashboardNav />
        </div>
      </SidebarAside>

      {/* 2. Right side: Fixed full-width top header + [Collapsible Folder Column | Main Content] */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Global fixed top bar (h-16): Logo + "Overmail" (never truncates) + compact Search bar + Right controls aligned with RightAppsRail */}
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
          <MailSearchInput mobileEnd />
          <LicenseIndicator />
          <div className="flex shrink-0 items-center gap-1">
            <Suspense fallback={null}><SettingsModal /></Suspense>
            {assistantEnabled && (
              <AssistantButton
                open={assistantOpen}
                onToggle={() => {
                  setAssistantOpen((current) => !current);
                  setAssistantFullSize(false);
                }}
              />
            )}
            <MailboxSelector />
          </div>
        </header>

        <DnsSkippedBanner />
        <StorageQuotaBanner />

        {/* Main workspace row below header */}
        <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {/* Desktop collapsible folder column: 232px when open, 0px when collapsed */}
          <div
            aria-hidden={minimal || undefined}
            inert={minimal || undefined}
            className={clsx(
              "hidden h-full shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none md:block",
              minimal ? "w-0 opacity-0 pointer-events-none" : "w-[232px] opacity-100",
            )}
          >
            <div className="h-full w-[232px]">
              <DashboardNav hideHeader />
            </div>
          </div>

          {/* Subtle left hover edge trigger when collapsed so moving toward the rail also wakes the flyout */}
          {minimal && (
            <div
              aria-hidden="true"
              onMouseEnter={openFlyout}
              onMouseLeave={scheduleCloseFlyout}
              className="hidden md:block absolute inset-y-0 left-0 z-30 w-2.5"
            />
          )}

          {/* Hover Flyout overlay (Gmail-style): opens over email list when hovering Mail while collapsed */}
          {minimal && (
            <div
              data-gmail-flyout={showFlyout ? "open" : "closed"}
              onMouseEnter={openFlyout}
              onMouseLeave={scheduleCloseFlyout}
              aria-hidden={!showFlyout}
              inert={!showFlyout}
              className={clsx(
                "hidden md:block absolute inset-y-1 left-0 z-50 w-[248px] overflow-hidden rounded-r-2xl border border-l-0 border-line bg-[#f6f8fc] shadow-[0_14px_34px_rgba(0,0,0,0.26)] transition-[transform,opacity] duration-150 ease-out motion-reduce:transition-none",
                showFlyout ? "translate-x-0 opacity-100 pointer-events-auto" : "-translate-x-3 opacity-0 pointer-events-none",
              )}
            >
              <SidebarExpandedOverride>
                <div className="h-full w-[248px]">
                  <DashboardNav hideHeader />
                </div>
              </SidebarExpandedOverride>
            </div>
          )}

          {/* Email list + reading pane + optional AI agent panel */}
          <div className={clsx("flex min-h-0 min-w-0 flex-1 overflow-hidden", minimal && "md:pl-2")}>
            <AssistantOpenContext.Provider value={assistantVisible}>
              <main
                id="main-content"
                tabIndex={-1}
                className={clsx(
                  "focus:outline-none page-flush min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-stable",
                  listPage ? "rounded-tl-3xl max-md:rounded-t-3xl max-md:bg-white max-md:pb-24" : "rounded-t-3xl bg-white",
                )}
                aria-hidden={assistantVisible && assistantFullSize}
                inert={assistantVisible && assistantFullSize}
              >
                {children}
              </main>
            </AssistantOpenContext.Provider>
            <aside
              className={clsx(
                assistantFullSize ? "pl-0" : "pl-4",
                "min-h-0 min-w-0 shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out motion-reduce:transition-none pr-2 pb-2 max-md:p-0",
                assistantVisible ? "" : "opacity-0",
              )}
              style={{ width: assistantVisible ? (assistantFullSize ? "100%" : "min(390px, 100%)") : "0px" }}
              aria-hidden={!assistantVisible}
              inert={!assistantVisible}
            >
              {assistantEnabled && (
                <AgentPanel
                  open={assistantVisible}
                  fullSize={assistantFullSize}
                  onToggleFullSize={() => setAssistantFullSize((current) => !current)}
                  onClose={() => {
                    setAssistantOpen(false);
                    setAssistantFullSize(false);
                  }}
                />
              )}
            </aside>
          </div>

          {/* Slim 56px Google-style right companion sidebar (all Overmail services) */}
          <RightAppsRail />
        </div>
      </div>

      <FloatingComposer showButton={!assistantVisible} />
      <UndoToasts />
      <AppToaster />
      <PromotionToast />
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <SidebarProvider expandedWidth={232} mobileOverlay>
        <MailboxProvider>
          <ComposeProvider>
            <MailSearchProvider>
              <ShortcutsProvider>
                <RouteTitle />
                <DashboardShell>{children}</DashboardShell>
              </ShortcutsProvider>
            </MailSearchProvider>
          </ComposeProvider>
        </MailboxProvider>
      </SidebarProvider>
    </AuthGuard>
  );
}
