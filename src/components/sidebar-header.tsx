"use client";

import Link from "next/link";
import { Menu } from "@/components/icons";
import { useBranding } from "./branding-provider";
import { useSidebar } from "./sidebar-state";
import type { SidebarHeaderProps } from "./sidebar-state-types";
import { Tooltip } from "./ui/tooltip";
import { useLanguage } from "./language-provider";

export function SidebarHeader({ href, label }: SidebarHeaderProps) {
	const { t } = useLanguage();
	const branding = useBranding();
	const { minimal, toggle } = useSidebar();
	const toggleButton = (
		<button
			type="button"
			onClick={toggle}
			className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200 dark:text-neutral-300 dark:hover:bg-white/10"
			aria-label={minimal ? t("navigation.expandMenu") : t("navigation.collapseMenu")}
		>
			<Menu size={20} />
		</button>
	);
	return (
		<div className="flex h-10 w-max max-w-[232px] items-center gap-2 px-1">
			<Tooltip label={minimal ? t("navigation.expandMenu") : t("navigation.collapseMenu")} placement="auto">
				{toggleButton}
			</Tooltip>
			<Link href={href} className="flex min-w-0 items-center gap-2.5 whitespace-nowrap">
				<img src={branding.iconUrl} height={32} width={32} alt="" className="h-8 w-8 shrink-0 object-contain" />
				<span className="truncate text-lg font-semibold text-neutral-800 dark:text-neutral-100">
					{label ?? branding.appName}
				</span>
			</Link>
		</div>
	);
}
