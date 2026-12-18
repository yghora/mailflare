"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import {
	CalendarClock,
	CalendarDays,
	HardDrive,
	Mail,
	Phone,
	Users,
	type LucideIcon,
} from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Tooltip } from "@/components/ui/tooltip";
import { builtApps } from "@/plugins/generated-apps";
import { useVisibleApps } from "@/plugins/use-visible-apps";

const APP_PATHS_BY_ID = new Map<string, readonly string[]>(builtApps.map((app) => [app.id, app.paths]));

type ServiceVisual = {
	Icon: LucideIcon;
	/** Accent color matching Gmail's subtle right-hand companion bar icons */
	colorClass: string;
	activeBgClass: string;
	indicatorClass: string;
};

const SERVICE_VISUALS: Record<string, ServiceVisual> = {
	"app-email": {
		Icon: Mail,
		colorClass: "text-[#E51923] dark:text-[#ff7b82]",
		activeBgClass: "bg-[#E51923]/12 dark:bg-[#ff7b82]/16",
		indicatorClass: "bg-[#E51923] dark:bg-[#ff7b82]",
	},
	"app-calendar": {
		Icon: CalendarDays,
		colorClass: "text-[#1a73e8] dark:text-[#669df6]",
		activeBgClass: "bg-[#1a73e8]/12 dark:bg-[#669df6]/16",
		indicatorClass: "bg-[#1a73e8] dark:bg-[#669df6]",
	},
	"app-booking": {
		Icon: CalendarClock,
		colorClass: "text-[#8430ce] dark:text-[#c58af9]",
		activeBgClass: "bg-[#8430ce]/12 dark:bg-[#c58af9]/16",
		indicatorClass: "bg-[#8430ce] dark:bg-[#c58af9]",
	},
	"app-drive": {
		Icon: HardDrive,
		colorClass: "text-[#0b8043] dark:text-[#5bb974]",
		activeBgClass: "bg-[#0b8043]/12 dark:bg-[#5bb974]/16",
		indicatorClass: "bg-[#0b8043] dark:bg-[#5bb974]",
	},
	"app-contacts": {
		Icon: Users,
		colorClass: "text-[#1967d2] dark:text-[#8ab4f8]",
		activeBgClass: "bg-[#1967d2]/12 dark:bg-[#8ab4f8]/16",
		indicatorClass: "bg-[#1967d2] dark:bg-[#8ab4f8]",
	},
	"app-calls": {
		Icon: Phone,
		colorClass: "text-[#1e8e3e] dark:text-[#81c995]",
		activeBgClass: "bg-[#1e8e3e]/12 dark:bg-[#81c995]/16",
		indicatorClass: "bg-[#1e8e3e] dark:bg-[#81c995]",
	},
};

function isPathActive(pathname: string, paths: readonly string[], href: string): boolean {
	if (!pathname) return false;
	const candidates = paths.length > 0 ? paths : [href];
	return candidates.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Slim 56px Google-style right companion sidebar listing all Overmail services
 * (E-mail, Calendário, Agendamentos, Drive, Contatos, Chamadas) as compact icons.
 */
export function RightAppsRail() {
	const { t, locale } = useLanguage();
	const pathname = usePathname() ?? "";
	const apps = useVisibleApps();

	const menuApps = apps?.filter((app) => app.menu && app.id !== "app-email") ?? [];

	return (
		<aside
			aria-label={locale === "pt-BR" ? "Serviços do Overmail" : "Overmail apps"}
			className="hidden h-full w-14 shrink-0 flex-col items-center py-2.5 select-none md:flex"
		>
			<nav className="flex w-full flex-col items-center gap-2.5">
				{menuApps.map((app) => {
					const visual = SERVICE_VISUALS[app.id];
					const label = t(app.labelKey as Parameters<typeof t>[0]);
					const active = isPathActive(pathname, APP_PATHS_BY_ID.get(app.id) ?? [], app.href);
					const Icon = visual?.Icon;

					return (
						<Tooltip key={app.id} label={label} placement="left">
							<Link
								href={app.href}
								aria-label={label}
								aria-current={active ? "page" : undefined}
								className={clsx(
									"group relative flex h-10 w-10 items-center justify-center rounded-full transition-colors outline-none focus-visible:outline-2 focus-visible:outline-focus",
									active
										? (visual?.activeBgClass ?? "bg-surface-muted")
										: "hover:bg-surface-muted/80",
								)}
							>
								{active && (
									<span
										aria-hidden="true"
										className={clsx(
											"absolute -right-2 h-5 w-[3px] rounded-l-full",
											visual?.indicatorClass ?? "bg-[#E51923]",
										)}
									/>
								)}
								{Icon ? (
									<Icon
										size={20}
										weight={active ? "fill" : "regular"}
										className={clsx(
											"transition-transform duration-150 group-hover:scale-110",
											visual.colorClass,
										)}
									/>
								) : (
									<img
										src={app.icon}
										alt=""
										className="h-5 w-5 object-contain transition-transform duration-150 group-hover:scale-110"
									/>
								)}
							</Link>
						</Tooltip>
					);
				})}
			</nav>

			{menuApps.length > 0 && (
				<div aria-hidden="true" className="my-3 h-px w-5 rounded-full bg-line-subtle" />
			)}
		</aside>
	);
}
