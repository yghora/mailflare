"use client";

import Link from "next/link";
import { useState } from "react";
import { useBranding } from "@/components/branding-provider";
import { useLanguage } from "@/components/language-provider";
import { LanguageSelector } from "@/components/language-selector";
import type { AuthShellProps } from "./types";

export function AuthShell({
	icon: Icon,
	title,
	description,
	children,
	footer,
	steps,
}: AuthShellProps) {
	const branding = useBranding();
	const { t } = useLanguage();
	const [iconUrl, setIconUrl] = useState(branding.iconUrl);
	const [iconFailed, setIconFailed] = useState(false);
	const [brandingIconUrl, setBrandingIconUrl] = useState(branding.iconUrl);

	// Start over with the new icon whenever the branding icon changes.
	if (brandingIconUrl !== branding.iconUrl) {
		setBrandingIconUrl(branding.iconUrl);
		setIconUrl(branding.iconUrl);
		setIconFailed(false);
	}

	return (
		<div className="flex min-h-dvh flex-col items-center justify-center bg-[#f0f4f9] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-[#1f1f1f] sm:px-6 sm:py-8 dark:bg-[#1e1f20] dark:text-[#e3e3e3]">
			<div className="flex w-full max-w-[1040px] flex-1 flex-col justify-between sm:flex-initial">
				<main className="flex flex-1 flex-col bg-[#ffffff] p-7 sm:min-h-[384px] sm:flex-initial sm:rounded-[28px] sm:p-9 lg:p-10 dark:bg-[#0e0e0e]">
					{/* Brand icon row — top left, Material 3 style */}
					<div className="flex items-center gap-2.5">
						<span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl">
							{iconFailed ? (
								<Icon className="h-9 w-9 text-[#E51923]" />
							) : (
								<img
									src={iconUrl}
									onError={() => {
										if (iconUrl !== "/icon-96.png") setIconUrl("/icon-96.png");
										else setIconFailed(true);
									}}
									alt={branding.appName}
									className="h-10 w-10 object-contain"
								/>
							)}
						</span>
					</div>

					{/* Two-column body */}
					<div className="mt-6 grid flex-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
						<section className="flex flex-col">
							<h1 className="text-[32px] font-normal leading-[1.2] tracking-[-0.015em] text-[#1f1f1f] sm:text-[36px] dark:text-[#e3e3e3]">
								{title}
							</h1>
							{description && (
								<div className="mt-4 max-w-md text-base leading-6 text-[#444746] dark:text-[#c4c7c5]">
									{description}
								</div>
							)}
						</section>

						<section className="flex min-w-0 flex-col justify-between lg:pt-1">
							{steps && (
								<div className="mb-6 flex flex-wrap gap-2 text-xs font-medium">
									{steps.map((step, index) => (
										<span key={step.label} className="flex items-center gap-2">
											<span
												className={
													step.active
														? "text-[#E51923] dark:text-[#ff7b82]"
														: "text-[#5f6368] dark:text-[#8e918f]"
												}
											>
												{index + 1}. {step.label}
											</span>
											{index < steps.length - 1 && (
												<span className="text-[#c4c7c5] dark:text-[#444746]">/</span>
											)}
										</span>
									))}
								</div>
							)}
							<div className="w-full">{children}</div>
							{footer && (
								<div className="mt-6 text-sm font-medium text-[#E51923] dark:text-[#ff7b82]">
									{footer}
								</div>
							)}
						</section>
					</div>
				</main>

				{/* External minimal footer bar — language selector left, links right */}
				<footer className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 text-xs text-[#444746] sm:px-3 sm:pt-4 sm:pb-0 dark:text-[#c4c7c5]">
					<div className="[&_select]:cursor-pointer [&_select]:rounded-lg [&_select]:bg-transparent [&_select]:px-2 [&_select]:py-1.5 [&_select]:text-xs [&_select]:font-normal [&_select]:text-[#444746] hover:[&_select]:bg-black/5 dark:[&_select]:text-[#c4c7c5] dark:hover:[&_select]:bg-white/10">
						<LanguageSelector variant="plain" />
					</div>
					<div className="flex items-center gap-1">
						<Link
							href="/forgot-password"
							className="rounded-lg px-3 py-1.5 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
						>
							{t("auth.help")}
						</Link>
						<span className="rounded-lg px-3 py-1.5 text-[#5f6368] dark:text-[#8e918f]">
							{branding.appName}
						</span>
					</div>
				</footer>
			</div>
		</div>
	);
}
