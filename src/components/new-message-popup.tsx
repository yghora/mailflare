"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mail, X } from "@/components/icons";
import { getEmailDisplayName } from "@/lib/email/address";
import { useLanguage } from "@/components/language-provider";
import { OverMailMascotPlayer } from "@/components/mascot/overmail-mascot-player";
import {
	getMascotNotifierSettings,
	isMascotTestMessageId,
	isVipNotificationEvent,
	playMascotSound,
	shouldShowMascotForEvent,
} from "@/lib/mascot-notifier";
import type { NewMessagePopupProps } from "./new-message-popup-types";

const AUTO_DISMISS_MS = 7_500;
const WALK_OUT_EXIT_MS = 500;

export function NewMessagePopup({
	notification,
	onDismiss,
}: NewMessagePopupProps) {
	const { t } = useLanguage();
	const settings = getMascotNotifierSettings();
	const showMascot = shouldShowMascotForEvent(notification, settings);
	const isTestPreview = isMascotTestMessageId(notification.messageId);
	const isVip = isVipNotificationEvent(notification, settings);

	const [petTick, setPetTick] = useState(0);
	const [hovered, setHovered] = useState(false);
	const [exiting, setExiting] = useState(false);
	const playedMessageIdRef = useRef<string | null>(null);
	const exitTimerRef = useRef<number | null>(null);
	const autoDismissTimerRef = useRef<number | null>(null);

	const triggerSmoothExit = useCallback(() => {
		if (exiting) return;
		if (!showMascot) {
			onDismiss();
			return;
		}
		setExiting(true);
		if (autoDismissTimerRef.current) {
			window.clearTimeout(autoDismissTimerRef.current);
			autoDismissTimerRef.current = null;
		}
		exitTimerRef.current = window.setTimeout(() => {
			onDismiss();
		}, WALK_OUT_EXIT_MS);
	}, [exiting, showMascot, onDismiss]);

	// Reset exit state when a new notification arrives
	useEffect(() => {
		setExiting(false);
		setPetTick(0);
		if (exitTimerRef.current) {
			window.clearTimeout(exitTimerRef.current);
			exitTimerRef.current = null;
		}
	}, [notification.messageId]);

	// Schedule smooth walk-out auto-dismiss (~7.5s active -> 500ms run-out -> dismiss)
	useEffect(() => {
		if (!showMascot) return;
		if (autoDismissTimerRef.current) window.clearTimeout(autoDismissTimerRef.current);
		autoDismissTimerRef.current = window.setTimeout(() => {
			triggerSmoothExit();
		}, AUTO_DISMISS_MS);

		return () => {
			if (autoDismissTimerRef.current) window.clearTimeout(autoDismissTimerRef.current);
		};
	}, [notification.messageId, showMascot, triggerSmoothExit]);

	// Clean up exit timer on unmount
	useEffect(() => {
		return () => {
			if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
			if (autoDismissTimerRef.current) window.clearTimeout(autoDismissTimerRef.current);
		};
	}, []);

	useEffect(() => {
		if (!showMascot) return;
		if (!settings.soundEnabled) return;
		const playKey = `${notification.messageId}:${settings.character}:${petTick}`;
		if (playedMessageIdRef.current === playKey) return;
		playedMessageIdRef.current = playKey;
		playMascotSound(settings.character);
	}, [notification.messageId, showMascot, settings.soundEnabled, settings.character, petTick]);

	// When VIP-only mode is active and the sender is not a VIP, stay quiet instead of alerting.
	if (settings.enabled && settings.mode === "vip" && !showMascot) {
		return null;
	}

	const senderLabel = notification.fromName ?? getEmailDisplayName(notification.from);
	const subjectLabel = notification.subject || t("list.noSubject");

	if (!showMascot) {
		return (
			<div className="pointer-events-auto fixed right-5 bottom-5 z-[100] w-[min(380px,calc(100vw-40px))] rounded-xl border border-neutral-200 bg-white p-4 shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
				<div className="flex items-start gap-3">
					<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700">
						<Mail className="h-5 w-5" />
					</div>
					<Link
						href={`/inbox/${notification.messageId}`}
						onClick={onDismiss}
						className="min-w-0 flex-1"
					>
						<p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
							{t("notification.newEmail")}
						</p>
						<p className="mt-0.5 truncate text-sm text-neutral-800 dark:text-neutral-200">
							{subjectLabel}
						</p>
						<p className="mt-1 truncate text-xs text-neutral-500 dark:text-neutral-400">
							{t("notification.from", { sender: senderLabel })}
						</p>
					</Link>
					<button
						type="button"
						onClick={onDismiss}
						className="rounded-full p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
					>
						<X className="h-4 w-4" />
						<span className="sr-only">{t("notification.dismiss")}</span>
					</button>
				</div>
			</div>
		);
	}

	const badgeText = isVip
		? settings.character === "cat"
			? "Miau! VIP"
			: "Au! VIP"
		: settings.character === "cat"
			? "Miau! Novo e-mail"
			: "Au! Novo e-mail";
	const petTooltip =
		settings.character === "cat"
			? "Clique para mais um miadinho!"
			: "Clique para mais um latidinho!";

	const cardContent = (
		<div className="min-w-0 flex-1">
			<div className="flex items-center gap-1.5">
				<span className="inline-flex items-center rounded-full bg-[#E51923] px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
					{badgeText}
				</span>
				{isTestPreview && (
					<span className="text-[10px] font-medium text-fg-subtle">
						{isVip ? "Festa VIP" : "Preview"}
					</span>
				)}
			</div>
			<p className="mt-1.5 truncate text-sm font-bold text-fg">
				{senderLabel}
			</p>
			<p className="mt-0.5 line-clamp-2 text-xs text-fg-secondary">
				{subjectLabel}
			</p>
		</div>
	);

	return (
		<div className="overmail-mascot-pop-in pointer-events-auto fixed right-5 bottom-5 z-[100] flex max-w-[calc(100vw-24px)] items-end gap-2">
			{/* Tactile Duolingo-style speech bubble card (fades softly as mascot runs out) */}
			<div
				className={`overmail-bubble-pop relative w-[min(290px,calc(100vw-148px))] rounded-2xl border-2 border-line bg-surface p-3.5 shadow-[0_5px_0_rgba(15,23,42,0.16),0_14px_28px_rgba(15,23,42,0.24)] transition-all duration-300 ${
					exiting ? "translate-y-2 opacity-0" : "opacity-100"
				}`}
			>
				<div className="flex items-start gap-2">
					{isTestPreview ? (
						<button
							type="button"
							onClick={triggerSmoothExit}
							className="min-w-0 flex-1 text-left"
						>
							{cardContent}
						</button>
					) : (
						<Link
							href={`/inbox/${notification.messageId}`}
							onClick={onDismiss}
							className="min-w-0 flex-1"
						>
							{cardContent}
						</Link>
					)}
					<button
						type="button"
						onClick={triggerSmoothExit}
						className="rounded-full p-1 text-fg-muted transition-colors hover:bg-surface-muted hover:text-fg"
					>
						<X className="h-4 w-4" />
						<span className="sr-only">{t("notification.dismiss")}</span>
					</button>
				</div>

				{/* Speech bubble pointer toward the mascot */}
				<div
					aria-hidden="true"
					className="absolute -right-[9px] bottom-7 h-4 w-4 rotate-45 border-t-2 border-r-2 border-line bg-surface"
				/>
			</div>

			{/* Native Articulated SVG Mascot */}
			<button
				type="button"
				onClick={() => !exiting && setPetTick((prev) => prev + 1)}
				onMouseEnter={() => setHovered(true)}
				onMouseLeave={() => setHovered(false)}
				title={petTooltip}
				className="group relative -mb-1 shrink-0 cursor-pointer rounded-2xl focus:outline-none"
			>
				<OverMailMascotPlayer
					character={settings.character}
					mode="alert"
					isVip={isVip}
					exiting={exiting}
					triggerCount={petTick}
					hovered={hovered}
					entranceKey={notification.messageId}
					className="h-36 w-36 drop-shadow-[0_10px_18px_rgba(15,23,42,0.22)] transition-transform duration-150 group-hover:scale-105 group-active:scale-95"
				/>
			</button>
		</div>
	);
}
