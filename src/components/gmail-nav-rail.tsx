"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import clsx from "clsx";
import { HardDrive, Image, Mail, Menu, Video } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSidebar } from "@/components/sidebar-state";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { useMessageCounts } from "@/hooks/use-message-counts";
import { Tooltip } from "@/components/ui/tooltip";

export type GmailNavRailProps = {
	onMailHoverStart?: () => void;
	onMailHoverEnd?: () => void;
	/** When false, renders the 64px top spacer without a menu toggle (for pages with no collapsible drawer). */
	showMenuToggle?: boolean;
};

/**
 * Permanent 68px Gmail-style left Navigation Rail shared across all Overmail apps:
 * - Top 64px cell: centered hamburger (☰) button aligned with the global header.
 * - Below: 4 clean monochromatic app buttons (Mail with unread badge, Chamadas, Fotos, Drive).
 */
export function GmailNavRail({ onMailHoverStart, onMailHoverEnd, showMenuToggle = true }: GmailNavRailProps) {
	const { t } = useLanguage();
	const { minimal, toggle } = useSidebar();
	const pathname = usePathname() ?? "";
	const searchParams = useSearchParams();
	const { selectedMailbox, isLoading } = useSelectedMailbox();
	const { counts } = useMessageCounts(selectedMailbox?.id, !isLoading);

	const inboxUnread = counts.folders.inbox?.unread ?? 0;
	const unreadBadge = inboxUnread > 99 ? "99+" : inboxUnread > 0 ? String(inboxUnread) : null;

	const isDrive = pathname === "/drive" || pathname.startsWith("/drive/");
	const isPhotos = isDrive && (searchParams?.get("types") ?? "").split(",").includes("photos");
	const isCalls = pathname === "/calls" || pathname.startsWith("/calls/");
	const isCalendarOrBooking =
		pathname === "/calendar" ||
		pathname.startsWith("/calendar/") ||
		pathname === "/booking" ||
		pathname.startsWith("/booking/");
	const isContacts = pathname === "/contacts" || pathname.startsWith("/contacts/");
	const isMail = !isDrive && !isCalls && !isCalendarOrBooking && !isContacts;

	const items = [
		{
			id: "mail",
			href: "/inbox",
			label: t("rail.mail"),
			Icon: Mail,
			active: isMail,
			badge: unreadBadge,
			onMouseEnter: onMailHoverStart,
			onMouseLeave: onMailHoverEnd,
		},
		{
			id: "calls",
			href: "/calls",
			label: t("rail.calls"),
			Icon: Video,
			active: isCalls,
			badge: null,
		},
		{
			id: "photos",
			href: "/drive?types=photos",
			label: t("rail.photos"),
			Icon: Image,
			active: isPhotos,
			badge: null,
		},
		{
			id: "drive",
			href: "/drive",
			label: t("rail.drive"),
			Icon: HardDrive,
			active: isDrive && !isPhotos,
			badge: null,
		},
	] as const;

	return (
		<div
			aria-label={t("rail.label")}
			className="hidden h-full w-[68px] shrink-0 flex-col items-center border-r border-line-subtle/60 bg-surface-subtle select-none md:flex"
		>
			{/* Top 64px cell: centered hamburger toggle aligned with the global top header */}
			<div className="flex h-16 w-full shrink-0 items-center justify-center">
				{showMenuToggle && (
					<Tooltip label={minimal ? t("navigation.expandMenu") : t("navigation.collapseMenu")} placement="right">
						<button
							type="button"
							onClick={toggle}
							aria-label={minimal ? t("navigation.expandMenu") : t("navigation.collapseMenu")}
							aria-expanded={!minimal}
							className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-surface-muted hover:text-fg"
						>
							<Menu size={20} />
						</button>
					</Tooltip>
				)}
			</div>

			{/* 4 monochromatic app items with pill active indicator and small label underneath */}
			<nav aria-label={t("rail.label")} className="flex w-full flex-1 flex-col items-center gap-3.5 pt-2">
				{items.map((item) => {
					const Icon = item.Icon;
					return (
						<Link
							key={item.id}
							href={item.href}
							aria-current={item.active ? "page" : undefined}
							onMouseEnter={"onMouseEnter" in item ? item.onMouseEnter : undefined}
							onMouseLeave={"onMouseLeave" in item ? item.onMouseLeave : undefined}
							className="group flex w-full flex-col items-center gap-1 px-1 py-0.5 text-center outline-none"
						>
							<span
								className={clsx(
									"relative flex h-8 w-12 items-center justify-center rounded-full transition-colors",
									item.active
										? "bg-[#E51923]/15 text-[#E51923]"
										: "text-fg-secondary group-hover:bg-surface-muted group-hover:text-fg",
								)}
							>
								<Icon size={19} weight={item.active ? "fill" : "regular"} />
								{item.badge && (
									<span className="absolute -top-1 -right-1 flex min-w-[18px] items-center justify-center rounded-full bg-[#E51923] px-1 text-[10px] font-bold leading-4 text-white shadow-xs">
										{item.badge}
									</span>
								)}
							</span>
							<span
								className={clsx(
									"max-w-[60px] truncate text-[11px] leading-tight transition-colors",
									item.active ? "font-semibold text-fg" : "font-medium text-fg-secondary group-hover:text-fg",
								)}
							>
								{item.label}
							</span>
						</Link>
					);
				})}
			</nav>
		</div>
	);
}
