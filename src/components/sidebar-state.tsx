"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { fetchCurrentUser } from "@/hooks/use-current-user";
import { readColumnWidth, readInitialColumnWidth, saveColumnWidth } from "./column-width-preferences";
import { isMobileViewport, useIsMobile } from "./sidebar-mobile-utils";
import { readInitialSidebarMinimal, saveInitialSidebarMinimal, syncInitialSidebarWidth } from "./sidebar-state-utils";
import type { SidebarProviderProps, SidebarState } from "./sidebar-state-types";

const SidebarContext = createContext<SidebarState>({ minimal: false, width: 260, userId: null, toggle: () => undefined, setWidth: () => undefined, setForcedMinimal: () => undefined, mobile: false, mobileOpen: false });

export function SidebarProvider({ children, expandedWidth = 260, mobileOverlay = false }: SidebarProviderProps) {
	const [minimal, setMinimal] = useState(false);
	const [forcedMinimal, setForcedMinimal] = useState(false);
	const [width, setWidth] = useState(expandedWidth);
	const [widthReady, setWidthReady] = useState(false);
	const [userId, setUserId] = useState<string | null>(null);
	const [storageKey, setStorageKey] = useState<string | null>(null);
	const pathname = usePathname();
	const mobile = useIsMobile();
	const [mobileOpen, setMobileOpen] = useState(false);
	// Overlay layouts have no minified rail on phones: the menu is either fully shown over the page or hidden.
	const overlay = mobileOverlay && mobile;
	const [syncedRoute, setSyncedRoute] = useState({ pathname, mobile });

	// Collapse on first load and after every navigation on phones, so the overlay never sticks open.
	if (syncedRoute.pathname !== pathname || syncedRoute.mobile !== mobile) {
		setSyncedRoute({ pathname, mobile });
		setMobileOpen(false);
		if (mobile) setMinimal(true);
		else if (syncedRoute.mobile) setMinimal(readInitialSidebarMinimal());
	}

	useLayoutEffect(() => {
		// eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after hydration, and the saved layout must apply before first paint
		setMinimal(isMobileViewport() || readInitialSidebarMinimal());
		setWidth(readInitialColumnWidth("sidebar", expandedWidth, 200, 480));
		const frame = requestAnimationFrame(() => setWidthReady(true));
		return () => cancelAnimationFrame(frame);
	}, [expandedWidth]);

	useLayoutEffect(() => {
		syncInitialSidebarWidth(width, minimal);
	}, [width, minimal]);

	useEffect(() => {
		// The sidebar preference is cosmetic, so every failure here degrades to the default.
		void fetchCurrentUser()
			.then((user) => {
				const userId = user?.id;
					if (!userId) return;
					setUserId(userId);
					const key = `mailflare-sidebar-minimal:${userId}`;
				setStorageKey(key);
		if (isMobileViewport()) return;
				try {
						const storedMinimal = localStorage.getItem(key);
						const savedMinimal = storedMinimal === null ? readInitialSidebarMinimal() : storedMinimal === "true";
						setMinimal(savedMinimal);
						saveInitialSidebarMinimal(savedMinimal);
						localStorage.setItem(key, String(savedMinimal));
						const savedWidth = readColumnWidth(userId, "sidebar", readInitialColumnWidth("sidebar", expandedWidth, 200, 480), 200, 480);
						setWidth(savedWidth);
						saveColumnWidth(userId, "sidebar", savedWidth);
				} catch {
					// Storage can be unavailable in private windows; keep the default.
				}
			})
			.catch(() => undefined);
	}, []);

	function toggle() {
		if (overlay) {
			setMobileOpen((current) => !current);
			return;
		}
		if (forcedMinimal) {
			setForcedMinimal(false);
			setMinimal(false);
			if (!isMobileViewport()) {
				saveInitialSidebarMinimal(false);
				if (storageKey) localStorage.setItem(storageKey, "false");
			}
			return;
		}
		setMinimal((current) => {
			const next = !current;
			if (!isMobileViewport()) {
				saveInitialSidebarMinimal(next);
				if (storageKey) localStorage.setItem(storageKey, String(next));
			}
			return next;
		});
	}

	const effectiveMinimal = !overlay && (minimal || forcedMinimal);

	return (
		<SidebarContext.Provider value={{ minimal: effectiveMinimal, width, userId, toggle, setWidth, setForcedMinimal, mobile: overlay, mobileOpen }}>
			<div
				data-sidebar-root="true"
				data-sidebar-minimal={effectiveMinimal ? "true" : "false"}
				data-sidebar-mobile={overlay ? "true" : "false"}
				className="h-full"
				style={{
					"--sidebar-width": widthReady ? `${minimal || forcedMinimal ? 72 : width}px` : `var(--persisted-sidebar-width, ${expandedWidth}px)`,
					"--sidebar-expanded-width": widthReady ? `${width}px` : `var(--persisted-sidebar-expanded-width, ${expandedWidth}px)`,
					"--sidebar-transition-duration": widthReady ? "200ms" : "0ms",
				} as React.CSSProperties}
			>
				{children}
			</div>
		</SidebarContext.Provider>
	);
}

export function useSidebar() {
	return useContext(SidebarContext);
}

/** Forces descendants (such as the collapsed Gmail hover flyout) to render full expanded labels. */
export function SidebarExpandedOverride({ children }: { children: React.ReactNode }) {
	const parent = useSidebar();
	return (
		<SidebarContext.Provider value={{ ...parent, minimal: false }}>
			{children}
		</SidebarContext.Provider>
	);
}
