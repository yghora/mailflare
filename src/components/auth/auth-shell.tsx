"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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
	cardRef,
	cardOverlay,
	exiting = false,
	shakeKey = 0,
}: AuthShellProps) {
	const branding = useBranding();
	const { t } = useLanguage();
	const internalCardRef = useRef<HTMLElement | null>(null);
	const [iconUrl, setIconUrl] = useState(branding.iconUrl);
	const [iconFailed, setIconFailed] = useState(false);
	const [brandingIconUrl, setBrandingIconUrl] = useState(branding.iconUrl);

	// Start over with the new icon whenever the branding icon changes.
	if (brandingIconUrl !== branding.iconUrl) {
		setBrandingIconUrl(branding.iconUrl);
		setIconUrl(branding.iconUrl);
		setIconFailed(false);
	}

	// Trigger a wide, deliberate physical shake on the login card whenever `shakeKey` increments.
	useEffect(() => {
		if (!shakeKey) return;
		if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
		const el = cardRef?.current ?? internalCardRef.current;
		if (!el || typeof el.animate !== "function") return;
		el.animate(
			[
				{ transform: "translate3d(0, 0, 0) rotate(0deg)" },
				{ transform: "translate3d(-16px, 0, 0) rotate(-1.1deg)", offset: 0.16 },
				{ transform: "translate3d(14px, 0, 0) rotate(0.95deg)", offset: 0.34 },
				{ transform: "translate3d(-10px, 0, 0) rotate(-0.65deg)", offset: 0.52 },
				{ transform: "translate3d(7px, 0, 0) rotate(0.4deg)", offset: 0.7 },
				{ transform: "translate3d(-3px, 0, 0) rotate(-0.18deg)", offset: 0.86 },
				{ transform: "translate3d(0, 0, 0) rotate(0deg)" },
			],
			{ duration: 680, easing: "cubic-bezier(0.45, 0.05, 0.55, 0.95)" },
		);
	}, [shakeKey, cardRef]);

	const setMainRef = (node: HTMLElement | null) => {
		internalCardRef.current = node;
		if (cardRef) {
			(cardRef as { current: HTMLElement | null }).current = node;
		}
	};

	return (
		<div className="flex min-h-dvh flex-col items-center justify-center bg-[#f0f4f9] px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[#1f1f1f] sm:px-6 sm:py-8 dark:bg-[#141517] dark:text-[#e3e3e3]">
			<div
				className={`flex w-full max-w-[432px] flex-col transition-all duration-300 ease-out ${
					exiting ? "scale-[0.97] opacity-0" : "scale-100 opacity-100"
				}`}
			>
				<main
					ref={setMainRef}
					className="relative flex flex-col overflow-visible rounded-[22px] border border-black/[0.08] bg-[#ffffff] p-6 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.22)] sm:p-8 dark:border-[#ffffff]/[0.09] dark:bg-[#0e0f11] dark:shadow-[0_24px_64px_-24px_rgba(0,0,0,0.75)]"
				>
					{/* Card-relative physics overlay (e.g. falling password dots) */}
					{cardOverlay}

					{/* Compact brand header — logo + title/subtitle side by side */}
					<header className="flex items-start gap-3.5">
						<span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl">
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
									className="h-11 w-11 object-contain"
								/>
							)}
						</span>
						<div className="min-w-0 flex-1">
							<h1 className="text-[21px] font-semibold leading-[1.2] tracking-[-0.02em] text-[#1f1f1f] sm:text-[23px] dark:text-[#f3f4f6]">
								{title}
							</h1>
							{description && (
								<div className="mt-1 text-sm leading-5 text-[#5f6368] dark:text-[#9ca3af]">
									{description}
								</div>
							)}
						</div>
					</header>

					{steps && (
						<div className="mt-5 flex flex-wrap gap-2 text-xs font-medium">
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

					<div className="mt-6 w-full">{children}</div>

					{footer && (
						<div className="mt-5 text-center text-sm font-medium text-[#E51923] dark:text-[#ff7b82]">
							{footer}
						</div>
					)}
				</main>

				{/* Minimal external footer bar — language selector left, links right */}
				<footer className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#5f6368] dark:text-[#8e918f]">
					<div className="[&_select]:cursor-pointer [&_select]:rounded-lg [&_select]:bg-transparent [&_select]:px-2 [&_select]:py-1.5 [&_select]:text-xs [&_select]:font-normal [&_select]:text-[#5f6368] hover:[&_select]:bg-black/5 dark:[&_select]:text-[#9ca3af] dark:hover:[&_select]:bg-[#ffffff]/10">
						<LanguageSelector variant="plain" />
					</div>
					<div className="flex items-center gap-1">
						<Link
							href="/forgot-password"
							className="rounded-lg px-2.5 py-1.5 transition-colors hover:bg-black/5 dark:hover:bg-[#ffffff]/10"
						>
							{t("auth.help")}
						</Link>
						<span className="rounded-lg px-2.5 py-1.5 opacity-80">
							{branding.appName}
						</span>
					</div>
				</footer>
			</div>
		</div>
	);
}
