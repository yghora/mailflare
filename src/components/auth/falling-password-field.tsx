"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, Eye, EyeOff } from "@/components/icons";

export type LoginPhase = "idle" | "checking" | "wrong" | "right";

export type FallenDot = {
	id: number;
	x: number;
	y: number;
	vx: number;
	vy: number;
	delay: number;
	released: boolean;
	/** 0 = falling from input, 1 = rolling on Floor 1 (Submit), 2 = rolling on Floor 2 (Passkey), 3 = on card floor */
	floor: 0 | 1 | 2 | 3;
	friction: number;
	rollSpeed: number;
	settled: boolean;
	consuming: boolean;
	scale: number;
	opacity: number;
};

const DOT_RADIUS = 3.75; // 7.5px diameter crisp corporate spheres
const DOT_DIAMETER = DOT_RADIUS * 2;
const DOT_SPACING = 11.5;

export function isTouchScreen(): boolean {
	return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches === true;
}

function prefersReducedMotion(): boolean {
	if (typeof window === "undefined") return false;
	return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

/**
 * Hook that drives the 60fps two-tier Falling Password rigid-body physics inside the login card:
 * 1. On wrong password, the card shakes and dots drop right-to-left out of the password box.
 * 2. Floor 1 (Submit button): dots bounce on the top edge of "Entrar", roll right, and tumble off its right edge.
 * 3. Floor 2 (Secondary / Passkey button): bouncing off the right wall, dots land on top of the Passkey button,
 *    roll leftward across it, and tumble off its left edge onto the card's bottom border.
 * 4. Card floor: dots bounce and scatter organically along the bottom border without clumping rigidly.
 * 5. As the user types a new password, each keystroke consumes one resting dot smoothly!
 */
export function useFallingDotsPhysics({
	cardRef,
	passwordBoxRef,
	submitBtnRef,
	secondaryBtnRef,
}: {
	cardRef: RefObject<HTMLElement | null>;
	passwordBoxRef: RefObject<HTMLDivElement | null>;
	submitBtnRef: RefObject<HTMLButtonElement | null>;
	secondaryBtnRef?: RefObject<HTMLButtonElement | null>;
}) {
	const [dots, setDots] = useState<FallenDot[]>([]);
	const dotsRef = useRef<FallenDot[]>([]);
	const dotIdRef = useRef(0);
	const rafRef = useRef<number | null>(null);
	const lastTimeRef = useRef<number>(0);

	const ensureLoop = () => {
		if (rafRef.current !== null) return;
		lastTimeRef.current = performance.now();

		const tick = (now: number) => {
			const dt = Math.min(0.028, Math.max(0.001, (now - lastTimeRef.current) / 1000));
			lastTimeRef.current = now;

			const cardEl = cardRef.current;
			const btnEl = submitBtnRef.current;
			if (!cardEl || !btnEl || dotsRef.current.length === 0) {
				rafRef.current = null;
				return;
			}

			const cardRect = cardEl.getBoundingClientRect();
			const btnRect = btnEl.getBoundingClientRect();
			const secRect = secondaryBtnRef?.current?.getBoundingClientRect() ?? null;

			const cardW = cardRect.width;
			const cardH = cardRect.height;
			const btnLeft = btnRect.left - cardRect.left;
			const btnRight = btnRect.right - cardRect.left;
			const btnTop = btnRect.top - cardRect.top;
			const secLeft = secRect ? secRect.left - cardRect.left : btnLeft;
			const secRight = secRect ? secRect.right - cardRect.left : btnRight;
			const secTop = secRect ? secRect.top - cardRect.top : null;
			const floorY = cardH; // rests directly on the bottom border line of the card
			const leftWall = 16;
			const rightWall = cardW - 9;

			let anyMoving = false;
			const list = dotsRef.current;
			const surviving: FallenDot[] = [];

			for (let i = 0; i < list.length; i++) {
				const d = { ...list[i] };

				// Consuming animation: smoothly shrink & fade out when user types a new char
				if (d.consuming) {
					d.scale = Math.max(0, d.scale - dt * 6.4);
					d.opacity = Math.max(0, d.opacity - dt * 6.4);
					if (d.opacity > 0.02) {
						surviving.push(d);
						anyMoving = true;
					}
					continue;
				}

				// Staggered right-to-left release wave
				if (!d.released) {
					d.delay -= dt;
					if (d.delay <= 0) {
						d.released = true;
						d.vy = 40;
						d.vx = 52 + (d.id % 5) * 10;
					}
					surviving.push(d);
					anyMoving = true;
					continue;
				}

				if (!d.settled) {
					const prevY = d.y;
					d.vy += 1860 * dt; // snappy, lively gravity
					d.x += d.vx * dt;
					d.y += d.vy * dt;

					// 1. FLOOR 1 — Top edge of the Submit button (rolls RIGHT -> tumbles off right edge)
					const overBtn1 = d.x >= btnLeft - 2 && d.x <= btnRight + 3;
					if (
						d.floor <= 1 &&
						overBtn1 &&
						d.vy >= 0 &&
						prevY + DOT_RADIUS <= btnTop + 14 &&
						d.y + DOT_RADIUS >= btnTop
					) {
						d.y = btnTop - DOT_RADIUS;
						d.vy = d.vy > 80 ? -d.vy * 0.36 : 0;
						d.floor = 1;
						d.vx = Math.max(d.vx, d.rollSpeed);
					} else if (d.floor === 1 && !overBtn1) {
						// Just rolled off the right cliff of Floor 1 -> drop toward Floor 2!
						d.floor = 2;
						d.vx = Math.min(d.vx, 145);
					}

					// 2. Right inner wall of card -> bounce cleanly leftward onto Floor 2 or card floor
					if (d.x + DOT_RADIUS >= rightWall) {
						d.x = rightWall - DOT_RADIUS;
						if (secTop !== null && d.y < secTop + 6) {
							// Rebound leftward onto Floor 2 (Passkey button top)
							d.vx = -(d.rollSpeed * 0.92);
							d.vy = Math.min(d.vy, 65);
						} else {
							d.vx = -Math.max(95, Math.abs(d.vx) * 0.72);
						}
					}

					// 3. FLOOR 2 — Top edge of the Secondary (Passkey) button (rolls LEFT -> tumbles off left edge)
					if (secTop !== null && d.floor === 2) {
						const overBtn2 = d.x >= secLeft - 3 && d.x <= secRight + 3;
						if (
							overBtn2 &&
							d.vy >= 0 &&
							prevY + DOT_RADIUS <= secTop + 14 &&
							d.y + DOT_RADIUS >= secTop
						) {
							d.y = secTop - DOT_RADIUS;
							d.vy = d.vy > 75 ? -d.vy * 0.34 : 0;
							// Keep crisp leftward momentum across Floor 2
							d.vx = Math.min(d.vx, -(d.rollSpeed * 0.88));
						} else if (d.x < secLeft - 3 && d.y > secTop - 4) {
							// Rolled off the left cliff of Floor 2 -> drop to card bottom border!
							d.floor = 3;
							d.vx = Math.max(d.vx, -135);
						}
					}

					// 4. Left inner wall of card -> varied rightward rebound so dots scatter across the entire card bottom
					if (d.x - DOT_RADIUS <= leftWall) {
						d.x = leftWall + DOT_RADIUS;
						d.vx = 95 + ((d.id * 43) % 210);
					}

					// 5. CARD FLOOR — Landing on the bottom border line of the card!
					if (d.y >= floorY) {
						d.y = floorY;
						d.floor = 3;
						if (Math.abs(d.vy) > 65) {
							d.vy = -d.vy * 0.35;
							d.vx *= 0.9;
						} else {
							d.vy = 0;
							d.vx *= Math.pow(d.friction, dt); // individualized rolling friction for natural scatter
							if (Math.abs(d.vx) < 7) {
								d.vx = 0;
								d.settled = true;
							}
						}
					}

					if (!d.settled) anyMoving = true;
				}

				surviving.push(d);
			}

			// 6. Elastic 1D ball-to-ball collision along the bottom card border so dots scatter naturally (no rigid clump!)
			const floorDots = surviving.filter((d) => !d.consuming && d.released && Math.abs(d.y - floorY) < 3);
			for (let a = 0; a < floorDots.length; a++) {
				for (let b = a + 1; b < floorDots.length; b++) {
					const da = floorDots[a];
					const db = floorDots[b];
					const dx = db.x - da.x;
					const minDist = DOT_DIAMETER + 2.2;
					if (Math.abs(dx) < minDist) {
						const push = (minDist - Math.abs(dx)) * 0.52;
						const dir = dx >= 0 ? 1 : -1;
						da.x = Math.max(leftWall, Math.min(rightWall - DOT_RADIUS, da.x - dir * push));
						db.x = Math.max(leftWall, Math.min(rightWall - DOT_RADIUS, db.x + dir * push));
						// Exchange a bit of momentum on contact so rolling dots nudge resting dots realistically
						const relVx = da.vx - db.vx;
						if (relVx * dir > 0) {
							const impulse = relVx * 0.55;
							da.vx -= impulse;
							db.vx += impulse;
							da.settled = false;
							db.settled = false;
						}
						if (Math.abs(push) > 0.15) anyMoving = true;
					}
				}
			}

			dotsRef.current = surviving;
			setDots(surviving);

			if (anyMoving && surviving.length > 0) {
				rafRef.current = requestAnimationFrame(tick);
			} else {
				rafRef.current = null;
			}
		};

		rafRef.current = requestAnimationFrame(tick);
	};

	useEffect(() => {
		return () => {
			if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
		};
	}, []);

	/** Drops `count` dots right-to-left out of the password input across both button tiers & onto the card bottom. */
	const dropDots = (count: number) => {
		if (prefersReducedMotion()) return;
		const cardEl = cardRef.current;
		const boxEl = passwordBoxRef.current;
		if (!cardEl || !boxEl) return;

		const cardRect = cardEl.getBoundingClientRect();
		const boxRect = boxEl.getBoundingClientRect();

		const startLeft = boxRect.left - cardRect.left + 16;
		const startY = boxRect.top - cardRect.top + boxRect.height / 2;
		const capped = Math.min(20, Math.max(4, count));
		const maxSpan = Math.max(40, boxRect.width - 64);
		const spacing = Math.min(DOT_SPACING, maxSpan / Math.max(1, capped));

		const spawned: FallenDot[] = Array.from({ length: capped }).map((_, idx) => {
			// Rightmost dot releases first (delay 0), wave sweeps right -> left!
			const reverseIdx = capped - 1 - idx;
			const speedJitter = (idx % 5) * 18 + Math.random() * 24;
			return {
				id: ++dotIdRef.current,
				x: startLeft + idx * spacing + DOT_RADIUS,
				y: startY,
				vx: 0,
				vy: 0,
				delay: reverseIdx * 0.032,
				released: false,
				floor: 0,
				// Smooth, varied rolling friction so dots glide and scatter naturally across the bottom edge
				friction: 0.26 + Math.random() * 0.34,
				rollSpeed: 180 + speedJitter,
				settled: false,
				consuming: false,
				scale: 1,
				opacity: 1,
			};
		});

		// Cap total resting dots on the card floor so repeated failed tries stay tidy
		const existing = dotsRef.current.filter((d) => !d.consuming).slice(-14);
		dotsRef.current = [...existing, ...spawned];
		setDots(dotsRef.current);
		ensureLoop();
	};

	/** Consumes one resting fallen dot from the bottom of the card each time the user types a new character. */
	const consumeOneDot = () => {
		const idx = dotsRef.current.findIndex((d) => !d.consuming);
		if (idx === -1) return;
		const next = dotsRef.current.map((d, i) => (i === idx ? { ...d, consuming: true } : d));
		dotsRef.current = next;
		setDots(next);
		ensureLoop();
	};

	/** Clears all remaining fallen dots smoothly (e.g. on login success). */
	const clearAllDots = () => {
		if (dotsRef.current.length === 0) return;
		const next = dotsRef.current.map((d) => ({ ...d, consuming: true }));
		dotsRef.current = next;
		setDots(next);
		ensureLoop();
	};

	return { dots, dropDots, consumeOneDot, clearAllDots };
}

/**
 * Renders the fallen dots inside `<AuthShell cardOverlay={...} />` relative to the card's exact borders.
 */
export function FallenDotsOverlay({ dots }: { dots: FallenDot[] }) {
	if (dots.length === 0) return null;
	return (
		<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 overflow-visible">
			{dots.map((d) => (
				<span
					key={d.id}
					style={{
						width: `${DOT_DIAMETER}px`,
						height: `${DOT_DIAMETER}px`,
						transform: `translate3d(${(d.x - DOT_RADIUS).toFixed(1)}px, ${(d.y - DOT_RADIUS).toFixed(1)}px, 0) scale(${d.scale.toFixed(2)})`,
						opacity: d.opacity,
					}}
					className="absolute top-0 left-0 rounded-full bg-[#1f1f1f] shadow-[0_1px_4px_rgba(0,0,0,0.28)] dark:bg-[#ffffff] dark:shadow-[0_0_8px_rgba(255,255,255,0.45)]"
				/>
			))}
		</div>
	);
}

/**
 * Corporate Falling Password input field:
 * - Visual twin of the E-mail input (identical 1px border, radius, fill, 16px font for zero iOS zoom).
 * - Renders crisp white password dots with brief last-character peek + blinking caret + inline eye button.
 * - On `phase === "right"`, all dots compress cleanly into the center and morph into a crisp circular check badge (✓).
 */
export function FallingPasswordField({
	id,
	name,
	label,
	labelRight,
	value,
	onChange,
	phase,
	hasError,
	errorId,
	required,
	autoComplete = "current-password",
	boxRef,
	inputRef,
	successOrbRef,
	hideSuccessOrb = false,
}: {
	id: string;
	name: string;
	label: string;
	labelRight?: ReactNode;
	value: string;
	onChange: (value: string) => void;
	phase: LoginPhase;
	hasError?: boolean;
	errorId?: string;
	required?: boolean;
	autoComplete?: string;
	boxRef: RefObject<HTMLDivElement | null>;
	inputRef: RefObject<HTMLInputElement | null>;
	successOrbRef?: RefObject<HTMLSpanElement | null>;
	hideSuccessOrb?: boolean;
}) {
	const [focused, setFocused] = useState(false);
	const [revealed, setRevealed] = useState(false);
	const [peekIndex, setPeekIndex] = useState<number | null>(null);
	const [boxWidth, setBoxWidth] = useState(360);
	const prevLenRef = useRef(value.length);
	const peekTimerRef = useRef<number | null>(null);

	useEffect(() => {
		const el = boxRef.current;
		if (!el) return;
		const update = () => setBoxWidth(Math.max(180, el.clientWidth));
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, [boxRef]);

	useEffect(() => {
		const prev = prevLenRef.current;
		prevLenRef.current = value.length;
		if (value.length > prev && !revealed && phase !== "right") {
			setPeekIndex(value.length - 1);
			if (peekTimerRef.current !== null) window.clearTimeout(peekTimerRef.current);
			peekTimerRef.current = window.setTimeout(() => setPeekIndex(null), 380);
		} else if (value.length < prev) {
			setPeekIndex(null);
		}
	}, [value.length, revealed, phase]);

	useEffect(() => {
		return () => {
			if (peekTimerRef.current !== null) window.clearTimeout(peekTimerRef.current);
		};
	}, []);

	const isSuccess = phase === "right";
	const isMasked = !revealed && !isSuccess;
	const chars = Array.from(value).slice(0, 26);
	const maxSpan = Math.max(40, boxWidth - 64);
	const spacing = Math.min(DOT_SPACING, maxSpan / Math.max(1, chars.length));
	const centerX = boxWidth / 2;

	return (
		<div>
			<div className="mb-1.5 flex items-center justify-between gap-2">
				<label
					htmlFor={id}
					className={`block text-[13px] font-medium transition-colors duration-150 ${
						hasError
							? "text-[#E51923] dark:text-[#ff7b82]"
							: "text-[#444746] dark:text-[#c4c7c5]"
					}`}
				>
					{label}
				</label>
				{labelRight}
			</div>

			<div
				ref={boxRef}
				className={`relative h-[52px] w-full rounded-[10px] border bg-black/[0.02] transition-colors dark:bg-[#ffffff]/[0.035] ${
					isSuccess
						? "border-[#16a34a]/70 dark:border-[#4ade80]/60"
						: hasError
							? "border-[#E51923]"
							: focused
								? "border-[#E51923]/80 dark:border-[#ffffff]/[0.32]"
								: "border-black/[0.14] hover:border-black/[0.24] dark:border-[#ffffff]/[0.14] dark:hover:border-[#ffffff]/[0.24]"
				}`}
			>
				<input
					ref={inputRef}
					id={id}
					name={name}
					type={revealed ? "text" : "password"}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					onFocus={() => setFocused(true)}
					onBlur={() => setFocused(false)}
					autoComplete={autoComplete}
					required={required}
					disabled={phase === "checking" || isSuccess}
					aria-invalid={hasError ? true : undefined}
					aria-describedby={hasError ? errorId : undefined}
					className={`relative z-10 h-full w-full bg-transparent pr-11 pl-4 text-base outline-none ${
						isMasked || isSuccess
							? "text-transparent caret-transparent selection:bg-transparent"
							: "text-[#1f1f1f] dark:text-[#f3f4f6]"
					}`}
				/>

				<style>{`
					@keyframes overmail-orb-squash {
						0% { transform: scale(0.32, 0.32); opacity: 0; }
						42% { transform: scale(1.32, 0.72); opacity: 1; }
						72% { transform: scale(0.9, 1.1); opacity: 1; }
						100% { transform: scale(1, 1); opacity: 1; }
					}
					@keyframes overmail-check-pop {
						0% { transform: scale(0.3) rotate(-18deg); opacity: 0; }
						65% { transform: scale(1.16) rotate(4deg); opacity: 1; }
						100% { transform: scale(1) rotate(0deg); opacity: 1; }
					}
				`}</style>

				{/* Crisp password dots: deliberately glide into center & fuse before fading */}
				{(isMasked || isSuccess) && chars.length > 0 && (
					<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
						{chars.map((ch, idx) => {
							const x = isSuccess ? centerX - DOT_RADIUS : 16 + idx * spacing;
							const isPeeking = !isSuccess && peekIndex === idx;
							const staggerMs = isSuccess ? Math.min(idx * 14, 140) : 0;
							return (
								<span
									key={idx}
									style={{
										transform: `translate3d(${x.toFixed(1)}px, ${isPeeking ? "16" : "22"}px, 0) scale(${isSuccess ? 0.85 : 1})`,
										opacity: isSuccess ? 0 : 1,
										transitionProperty: "transform, opacity",
										transitionDuration: isSuccess ? "440ms, 130ms" : "180ms, 180ms",
										transitionDelay: isSuccess ? `${staggerMs}ms, ${370 + Math.round(staggerMs * 0.4)}ms` : "0ms, 0ms",
										transitionTimingFunction: "cubic-bezier(0.22, 0.86, 0.36, 1), ease-out",
									}}
									className={
										isPeeking
											? "absolute top-0 left-0 text-base font-medium leading-none text-[#1f1f1f] dark:text-[#ffffff]"
											: "absolute top-0 left-0 h-[7.5px] w-[7.5px] rounded-full bg-[#1f1f1f] dark:bg-[#ffffff]"
									}
								>
									{isPeeking ? ch : null}
								</span>
							);
						})}

						{/* Subtle blinking caret */}
						{focused && !isSuccess && (
							<span
								style={{
									transform: `translate3d(${(16 + chars.length * spacing + 3).toFixed(1)}px, 16px, 0)`,
								}}
								className="absolute top-0 left-0 h-[18px] w-[1.5px] animate-pulse bg-[#E51923] dark:bg-[#ffffff]/80"
							/>
						)}
					</div>
				)}

				{/* Blinking caret when empty and focused */}
				{isMasked && chars.length === 0 && focused && (
					<span
						aria-hidden="true"
						className="pointer-events-none absolute top-[16px] left-4 z-20 h-[18px] w-[1.5px] animate-pulse bg-[#E51923] dark:bg-[#ffffff]/80"
					/>
				)}

				{/* Merged squashed orb + crisp checkmark badge inside the password box on success */}
				{isSuccess && (
					<div
						aria-hidden="true"
						className={`pointer-events-none absolute inset-0 z-20 flex items-center justify-center ${
							hideSuccessOrb ? "opacity-0" : "opacity-100"
						}`}
					>
						<span
							ref={successOrbRef}
							style={{
								animation: "overmail-orb-squash 380ms cubic-bezier(0.22, 1, 0.36, 1) 360ms both",
							}}
							className="flex h-7 w-7 items-center justify-center rounded-full bg-[#16a34a] text-[#ffffff] shadow-[0_2px_12px_rgba(22,163,74,0.45)] dark:bg-[#ffffff] dark:text-[#0e0f11] dark:shadow-[0_0_18px_rgba(255,255,255,0.45)]"
						>
							<span
								style={{
									animation: "overmail-check-pop 260ms cubic-bezier(0.22, 1, 0.36, 1) 520ms both",
								}}
								className="flex items-center justify-center"
							>
								<Check className="h-4 w-4 stroke-[3]" />
							</span>
						</span>
					</div>
				)}

				{/* Inline show/hide password eye icon */}
				<button
					type="button"
					tabIndex={-1}
					disabled={isSuccess}
					onClick={() => setRevealed((v) => !v)}
					aria-label={revealed ? "Ocultar senha" : "Mostrar senha"}
					className="absolute top-1/2 right-2.5 z-20 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#5f6368] transition-colors hover:bg-black/5 hover:text-[#1f1f1f] disabled:opacity-40 dark:text-[#9ca3af] dark:hover:bg-[#ffffff]/10 dark:hover:text-[#ffffff]"
				>
					{revealed ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}
				</button>
			</div>
		</div>
	);
}

/**
 * Corporate vertical slot-transition submit button (matching ESSE.mp4):
 * Smoothly slides between "Entrar" -> "[spinner] Entrando..." -> "Bem-vindo de volta".
 */
export function SlotSubmitButton({
	buttonRef,
	phase,
	idleLabel,
	checkingLabel,
	doneLabel,
	disabled,
}: {
	buttonRef: RefObject<HTMLButtonElement | null>;
	phase: LoginPhase;
	idleLabel: string;
	checkingLabel: string;
	doneLabel: string;
	disabled?: boolean;
}) {
	const isChecking = phase === "checking";
	const isRight = phase === "right";
	const activeSlot = isRight ? 2 : isChecking ? 1 : 0;

	return (
		<button
			ref={buttonRef}
			type="submit"
			disabled={disabled || isChecking || isRight}
			className={`relative inline-flex h-[46px] w-full cursor-pointer items-center justify-center overflow-hidden rounded-[10px] px-5 text-[15px] font-semibold transition-all duration-200 active:scale-[0.99] disabled:cursor-default ${
				isRight
					? "bg-[#16a34a] text-[#ffffff] shadow-[0_6px_20px_-6px_rgba(22,163,74,0.5)] dark:bg-[#ffffff] dark:text-[#0e0f11] dark:shadow-[0_6px_20px_-6px_rgba(255,255,255,0.28)]"
					: "bg-[#E51923] text-[#ffffff] shadow-[0_6px_20px_-6px_rgba(229,25,35,0.5)] hover:bg-[#cf161f] disabled:opacity-80"
			}`}
		>
			<span className="relative flex h-6 w-full items-center justify-center overflow-hidden">
				{/* Slot 0: Idle ("Entrar") */}
				<span
					className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ease-out ${
						activeSlot === 0
							? "translate-y-0 opacity-100"
							: "-translate-y-7 opacity-0"
					}`}
				>
					{idleLabel}
				</span>

				{/* Slot 1: Checking ("[spinner] Entrando...") */}
				<span
					className={`absolute inset-0 flex items-center justify-center gap-2 transition-all duration-200 ease-out ${
						activeSlot === 1
							? "translate-y-0 opacity-100"
							: activeSlot < 1
								? "translate-y-7 opacity-0"
								: "-translate-y-7 opacity-0"
					}`}
				>
					<span
						aria-hidden="true"
						className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current/30 border-t-current"
					/>
					<span>{checkingLabel}</span>
				</span>

				{/* Slot 2: Success ("Bem-vindo de volta") */}
				<span
					className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ease-out ${
						activeSlot === 2
							? "translate-y-0 opacity-100"
							: "translate-y-7 opacity-0"
					}`}
				>
					{doneLabel}
				</span>
			</span>
		</button>
	);
}
