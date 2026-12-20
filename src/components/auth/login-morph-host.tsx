"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "@/components/icons";

export const LOGIN_MORPH_START_EVENT = "overmail:login-morph-start";
export const SPLASH_STATE_EVENT = "overmail:splash-state";

export type LoginMorphDetail = {
	/** Viewport center X of the starting check orb. */
	x: number;
	/** Viewport center Y of the starting check orb. */
	y: number;
	/** Starting diameter in px (typically 28). */
	size: number;
	/** Brand icon URL (defaults to /icon-192.png). */
	iconUrl?: string;
};

export type SplashStateDetail = {
	visible: boolean;
	contentReady: boolean;
};

export function dispatchLoginMorph(detail: LoginMorphDetail) {
	if (typeof window === "undefined") return;
	window.dispatchEvent(new CustomEvent<LoginMorphDetail>(LOGIN_MORPH_START_EVENT, { detail }));
}

export function dispatchSplashState(detail: SplashStateDetail) {
	if (typeof window === "undefined") return;
	window.dispatchEvent(new CustomEvent<SplashStateDetail>(SPLASH_STATE_EVENT, { detail }));
}

type MorphStage = "idle" | "init" | "lift" | "spin" | "loading" | "handoff";

const LOGO_SIZE = 80; // Matches LoadingTransition's `h-20 w-20`
const SPLASH_ICON = "/icon-192.png";

/**
 * Fullscreen cross-route morph overlay mounted inside `<Providers>`.
 * Takes over the checkmark orb from the login screen at its exact screen pixel,
 * lifts it to the center of the viewport, spins & morphs it into the red Overmail logo,
 * reveals the loading bar underneath, and hands off seamlessly to `LoadingTransition`
 * with zero blank screen or logo jump.
 */
export function LoginMorphHost() {
	const [stage, setStage] = useState<MorphStage>("idle");
	const [originOffset, setOriginOffset] = useState({ dx: 0, dy: 0, startScale: 0.35 });
	const [iconSrc, setIconSrc] = useState(SPLASH_ICON);
	const [barProgress, setBarProgress] = useState(8);

	const splashStateRef = useRef<SplashStateDetail>({ visible: false, contentReady: false });
	const timersRef = useRef<number[]>([]);

	const clearTimers = () => {
		for (const id of timersRef.current) window.clearTimeout(id);
		timersRef.current = [];
	};

	const schedule = (fn: () => void, ms: number) => {
		const id = window.setTimeout(fn, ms);
		timersRef.current.push(id);
	};

	useEffect(() => {
		function onMorphStart(event: Event) {
			const detail = (event as CustomEvent<LoginMorphDetail>).detail;
			if (!detail) return;
			clearTimers();
			splashStateRef.current = { visible: false, contentReady: false };

			// LoadingTransition centers a `flex-col gap-6` stack of [80px logo] + [24px gap] + [6px bar] = 110px.
			// Therefore the logo's center sits 15px above the exact viewport vertical center.
			const targetX = window.innerWidth / 2;
			const targetY = window.innerHeight / 2 - 15;
			const dx = detail.x - targetX;
			const dy = detail.y - targetY;
			const startScale = Math.max(0.25, Math.min(1, (detail.size || 28) / LOGO_SIZE));

			setOriginOffset({ dx, dy, startScale });
			setIconSrc(detail.iconUrl || SPLASH_ICON);
			setBarProgress(8);
			setStage("init");

			// Next paint: begin gliding the check orb from the password field to viewport center.
			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					setStage("lift");
				});
			});

			// 240ms: orb approaches center -> check shrinks out, orb spins & morphs into Overmail red logo.
			schedule(() => {
				setStage("spin");
			}, 240);

			// 700ms: Overmail logo settles crisp at 80x80 -> reveal loading bar underneath.
			schedule(() => {
				setStage("loading");
				setBarProgress(18);
			}, 700);

			// Safety net: never trap the screen if navigation fails or is cancelled.
			schedule(() => {
				setStage("handoff");
				schedule(() => setStage("idle"), 260);
			}, 5200);
		}

		function onSplashState(event: Event) {
			const detail = (event as CustomEvent<SplashStateDetail>).detail;
			if (!detail) return;
			splashStateRef.current = detail;
		}

		window.addEventListener(LOGIN_MORPH_START_EVENT, onMorphStart);
		window.addEventListener(SPLASH_STATE_EVENT, onSplashState);
		return () => {
			clearTimers();
			window.removeEventListener(LOGIN_MORPH_START_EVENT, onMorphStart);
			window.removeEventListener(SPLASH_STATE_EVENT, onSplashState);
		};
	}, []);

	// Once in the `loading` stage, monitor `LoadingTransition` and hand off cleanly with zero flash.
	useEffect(() => {
		if (stage !== "loading") return;

		let handedOff = false;
		const tryHandoff = () => {
			if (handedOff) return;
			const { visible, contentReady } = splashStateRef.current;
			if (visible) {
				// Pixel-identical LoadingTransition splash is mounted directly behind us: fade smoothly to it.
				handedOff = true;
				setStage("handoff");
				schedule(() => setStage("idle"), 220);
			} else if (contentReady) {
				// Inbox is already ready (e.g. second login in same tab): finish bar to 100% and reveal.
				handedOff = true;
				setBarProgress(100);
				schedule(() => {
					setStage("handoff");
					schedule(() => setStage("idle"), 260);
				}, 180);
			}
		};

		// Let the loading bar be visible for at least 220ms before handing off so the reveal feels intentional.
		const minHold = window.setTimeout(() => {
			tryHandoff();
		}, 220);

		const poll = window.setInterval(() => {
			tryHandoff();
		}, 60);

		const onSplashUpdate = () => {
			window.setTimeout(tryHandoff, 120);
		};
		window.addEventListener(SPLASH_STATE_EVENT, onSplashUpdate);

		return () => {
			window.clearTimeout(minHold);
			window.clearInterval(poll);
			window.removeEventListener(SPLASH_STATE_EVENT, onSplashUpdate);
		};
	}, [stage]);

	if (stage === "idle") return null;

	const isInit = stage === "init";
	const isSpinOrLater = stage === "spin" || stage === "loading" || stage === "handoff";
	const showBar = stage === "loading" || stage === "handoff";
	const isHandoff = stage === "handoff";

	return (
		<div
			aria-hidden="true"
			className={`fixed inset-0 z-[120] flex items-center justify-center transition-opacity ${
				isHandoff ? "pointer-events-none duration-200 opacity-0" : "duration-300 opacity-100"
			}`}
		>
			<style>{`
				@keyframes overmail-logo-spin-morph {
					0% {
						transform: rotate(0deg) scale(0.92, 1.08);
						border-radius: 9999px;
					}
					38% {
						transform: rotate(195deg) scale(1.1, 0.92);
						border-radius: 36px;
					}
					74% {
						transform: rotate(372deg) scale(0.96, 1.04);
						border-radius: 18px;
					}
					100% {
						transform: rotate(360deg) scale(1, 1);
						border-radius: 16px;
					}
				}
			`}</style>

			{/* Backdrop uses the exact `bg-[#f6f8fc]` token mapped in globals.css to match LoadingTransition */}
			<div
				className={`absolute inset-0 bg-[#f6f8fc] transition-opacity duration-300 ease-out ${
					isInit ? "opacity-0" : "opacity-100"
				}`}
			/>

			{/* Exact same layout geometry as LoadingTransition: `flex w-64 flex-col items-center gap-6` */}
			<div className="relative z-10 flex w-64 flex-col items-center gap-6">
				{/* Position & scale wrapper: glides from exact password-orb pixel to viewport center */}
				<div
					style={{
						transform: isInit
							? `translate3d(${originOffset.dx.toFixed(1)}px, ${originOffset.dy.toFixed(1)}px, 0) scale(${originOffset.startScale.toFixed(3)})`
							: "translate3d(0, 0, 0) scale(1)",
						transition: "transform 440ms cubic-bezier(0.22, 1, 0.36, 1)",
					}}
					className="relative h-20 w-20"
				>
					{/* Morphing orb -> Overmail rounded-2xl logo container */}
					<div
						style={{
							animation: isSpinOrLater
								? "overmail-logo-spin-morph 460ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
								: undefined,
							borderRadius: isSpinOrLater ? "16px" : "9999px",
						}}
						className={`relative flex h-20 w-20 items-center justify-center overflow-hidden transition-shadow duration-300 ${
							isSpinOrLater
								? "bg-[#E51923] shadow-[0_14px_38px_-10px_rgba(229,25,35,0.55)]"
								: "bg-[#16a34a] text-[#ffffff] shadow-[0_6px_24px_rgba(22,163,74,0.45)] dark:bg-[#ffffff] dark:text-[#0e0f11] dark:shadow-[0_0_28px_rgba(255,255,255,0.4)]"
						}`}
					>
						{/* Checkmark exits cleanly as spin begins */}
						<span
							className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ease-in ${
								isSpinOrLater ? "scale-[0.25] rotate-90 opacity-0" : "scale-100 rotate-0 opacity-100"
							}`}
						>
							<Check className="h-10 w-10 stroke-[3]" />
						</span>

						{/* Overmail red square brand logo blooms in during the spin */}
						<img
							src={iconSrc}
							onError={() => {
								if (iconSrc !== SPLASH_ICON) setIconSrc(SPLASH_ICON);
							}}
							alt=""
							className={`h-20 w-20 rounded-2xl object-contain transition-all duration-300 ease-out ${
								isSpinOrLater ? "scale-100 opacity-100" : "scale-50 opacity-0"
							}`}
						/>
					</div>
				</div>

				{/* Loading bar reveals cleanly underneath the settled Overmail logo */}
				<div
					className={`w-full transition-all duration-300 ease-out ${
						showBar ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
					}`}
				>
					<div className="h-1.5 overflow-hidden rounded-full bg-blue-100">
						<div
							className="h-full rounded-full bg-blue-600 transition-[width] duration-300 ease-out"
							style={{ width: `${barProgress}%` }}
						/>
					</div>
				</div>
			</div>
		</div>
	);
}
