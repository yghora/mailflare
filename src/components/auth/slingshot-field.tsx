"use client";

import {
	useEffect,
	useRef,
	useState,
	type HTMLAttributes,
	type PointerEvent as ReactPointerEvent,
	type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff } from "@/components/icons";

type BallParticle = {
	id: number;
	char: string;
	x: number;
	y: number;
	vx: number;
	vy: number;
	rot: number;
	vrot: number;
	age: number;
	opacity: number;
	isDot: boolean;
	size: number;
};

export type SlingshotFieldProps = {
	id: string;
	name: string;
	type?: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	autoComplete?: string;
	autoFocus?: boolean;
	inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
	autoCapitalize?: string;
	autoCorrect?: string;
	spellCheck?: boolean;
	required?: boolean;
	hasError?: boolean;
	errorId?: string;
	/** Increment this counter to trigger the deep V-slingshot pullback + cohesive rainbow arc launch with floor bounce. */
	rejectTrigger?: number;
	/** When true (e.g. password), clears the field at the exact moment the slingshot launches the dots. */
	clearOnLaunch?: boolean;
	/** Visual phase accent when checking or succeeding. */
	status?: "idle" | "checking" | "error" | "success";
	/** Optional inline show/hide password eye toggle inside the right side of the field. */
	showPasswordToggle?: boolean;
	/** Optional right-aligned element on the label row (e.g. Forgot password link). */
	labelRight?: ReactNode;
};

function prefersReducedMotion(): boolean {
	if (typeof window === "undefined") return false;
	return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

function easeOutCubic(t: number): number {
	return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

function easeInOutCubic(t: number): number {
	const x = Math.min(1, Math.max(0, t));
	return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Evaluates the Y offset (below boxH) along the bottom elastic cord at normalized x in [0, 1].
 * Smoothly blends between a soft quadratic hammock (vBlend=0) and a taut V-slingshot (vBlend=1).
 */
function cordYAt(t: number, sag: number, vBlend: number): number {
	const clamped = Math.min(1, Math.max(0, t));
	// Soft quadratic hammock: 4*t*(1-t)*sag
	const hammock = 4 * clamped * (1 - clamped) * sag;
	// Taut V-slingshot with tiny rounded cradle at apex (t=0.5)
	const dist = Math.abs(clamped - 0.5) * 2; // 0 at center, 1 at edges
	const vCurve = (1 - Math.pow(dist, 1.08)) * sag;
	return hammock * (1 - vBlend) + vCurve * vBlend;
}

/**
 * Overmail Slingshot Input Field:
 * - Full rounded-rectangle SVG border whose bottom edge is a live 60fps elastic cord.
 * - Weight-sensitive hammock sag as you type, with crisp dots riding directly on the curve
 *   and brief last-character peek (matching native iOS/modern password UX).
 * - On rejection (`rejectTrigger`), pulls down into a dramatic Overmail Red (#E51923) V-slingshot
 *   with all password dots sliding down into the V cradle, then snaps violently upward launching
 *   bright spheres in a cohesive rainbow arc that fall and bounce along the bottom of the screen.
 */
export function SlingshotField({
	id,
	name,
	type = "text",
	label,
	value,
	onChange,
	autoComplete,
	autoFocus,
	inputMode,
	autoCapitalize,
	autoCorrect,
	spellCheck,
	required,
	hasError,
	errorId,
	rejectTrigger = 0,
	clearOnLaunch = false,
	status = "idle",
	showPasswordToggle = false,
	labelRight,
}: SlingshotFieldProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	const [focused, setFocused] = useState(false);
	const [revealed, setRevealed] = useState(false);
	const [mounted, setMounted] = useState(false);
	const [width, setWidth] = useState(380);
	const [sag, setSag] = useState(0);
	const [vBlend, setVBlend] = useState(0);
	const [pullX, setPullX] = useState(0.5);
	const [phase, setPhase] = useState<"idle" | "pulling" | "launching">("idle");
	const [pullProgress, setPullProgress] = useState(0);
	const [pullChars, setPullChars] = useState<string[]>([]);
	const [particles, setParticles] = useState<BallParticle[]>([]);
	const [peekIndex, setPeekIndex] = useState<number | null>(null);

	// Live physics refs for 60fps rAF
	const sagRef = useRef(0);
	const velRef = useRef(0);
	const targetSagRef = useRef(0);
	const vBlendRef = useRef(0);
	const targetVBlendRef = useRef(0);
	const draggingRef = useRef(false);
	const rafRef = useRef<number | null>(null);
	const lastTimeRef = useRef<number>(0);
	const particlesRef = useRef<BallParticle[]>([]);
	const particleIdRef = useRef(0);
	const prevValueLenRef = useRef(value.length);
	const prevRejectRef = useRef(rejectTrigger);
	const peekTimerRef = useRef<number | null>(null);
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;

	const effectiveType = showPasswordToggle && type === "password" ? (revealed ? "text" : "password") : type;
	const isPasswordMasked = effectiveType === "password";

	useEffect(() => {
		setMounted(true);
	}, []);

	useEffect(() => {
		const el = containerRef.current;
		if (!el) return;
		const update = () => setWidth(Math.max(200, Math.round(el.clientWidth)));
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	// Core 60fps damped spring + viewport-level ballistic bounce loop
	const ensureLoop = () => {
		if (rafRef.current !== null) return;
		lastTimeRef.current = performance.now();

		const tick = (now: number) => {
			const dt = Math.min(0.032, Math.max(0.001, (now - lastTimeRef.current) / 1000));
			lastTimeRef.current = now;

			// 1. Damped harmonic spring for the elastic cord
			if (!draggingRef.current) {
				const isPulling = targetVBlendRef.current > 0.5;
				const stiffness = isPulling ? 180 : 360;
				const damping = isPulling ? 19 : 14;
				const force = -stiffness * (sagRef.current - targetSagRef.current) - damping * velRef.current;
				velRef.current += force * dt;
				sagRef.current += velRef.current * dt;
				setSag(sagRef.current);

				// Smoothly interpolate V-sharpness
				const dv = targetVBlendRef.current - vBlendRef.current;
				if (Math.abs(dv) > 0.005) {
					vBlendRef.current += dv * Math.min(1, dt * (isPulling ? 10 : 18));
					setVBlend(vBlendRef.current);
				} else if (vBlendRef.current !== targetVBlendRef.current) {
					vBlendRef.current = targetVBlendRef.current;
					setVBlend(vBlendRef.current);
				}
			}

			// 2. Viewport-level ballistic gravity + floor/wall bounce for launched balls
			let aliveParticles = false;
			if (particlesRef.current.length > 0) {
				const floorY = typeof window !== "undefined" ? window.innerHeight - 14 : 780;
				const maxX = typeof window !== "undefined" ? window.innerWidth - 14 : 1200;
				const next: BallParticle[] = [];

				for (const p of particlesRef.current) {
					const age = p.age + dt;
					let nx = p.x + p.vx * dt;
					let ny = p.y + p.vy * dt;
					let nvx = p.vx;
					let nvy = p.vy + 1850 * dt; // crisp gravity

					// Elastic bounce on viewport floor
					if (ny >= floorY) {
						ny = floorY;
						if (Math.abs(nvy) > 65) {
							nvy = -nvy * 0.52;
							nvx *= 0.88;
						} else {
							nvy = 0;
							nvx *= 0.92;
						}
					}
					// Gentle bounce off left/right viewport edges
					if (nx < 10) {
						nx = 10;
						nvx = Math.abs(nvx) * 0.65;
					} else if (nx > maxX) {
						nx = maxX;
						nvx = -Math.abs(nvx) * 0.65;
					}

					const nrot = p.rot + p.vrot * dt;
					// Stay 100% bright through the entire arc and first bounces, then gently fade
					const nOpacity = age < 1.75 ? 1 : Math.max(0, 1 - (age - 1.75) / 0.65);

					if (nOpacity > 0.02 && age < 2.6) {
						next.push({
							...p,
							x: nx,
							y: ny,
							vx: nvx,
							vy: nvy,
							rot: nrot,
							age,
							opacity: nOpacity,
						});
					}
				}
				particlesRef.current = next;
				setParticles(next);
				aliveParticles = next.length > 0;
			}

			const cordMoving =
				draggingRef.current ||
				Math.abs(sagRef.current - targetSagRef.current) > 0.12 ||
				Math.abs(velRef.current) > 0.35 ||
				Math.abs(vBlendRef.current - targetVBlendRef.current) > 0.008;

			if (cordMoving || aliveParticles) {
				rafRef.current = requestAnimationFrame(tick);
			} else {
				sagRef.current = targetSagRef.current;
				velRef.current = 0;
				vBlendRef.current = targetVBlendRef.current;
				setSag(targetSagRef.current);
				setVBlend(targetVBlendRef.current);
				rafRef.current = null;
			}
		};

		rafRef.current = requestAnimationFrame(tick);
	};

	useEffect(() => {
		return () => {
			if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
			if (peekTimerRef.current !== null) window.clearTimeout(peekTimerRef.current);
		};
	}, []);

	// Weight-based hammock sag + tactile bounce + brief last-character peek on keystroke
	useEffect(() => {
		const prev = prevValueLenRef.current;
		prevValueLenRef.current = value.length;
		if (phase !== "idle") return;

		// Persistent hammock sag proportional to character weight (just like CERTO.mp4!)
		const weightSag = prefersReducedMotion()
			? 0
			: isPasswordMasked
				? Math.min(18, value.length * 1.15)
				: Math.min(7, value.length * 0.3);
		targetSagRef.current = weightSag;
		targetVBlendRef.current = 0;

		if (prev !== value.length && !prefersReducedMotion()) {
			const added = value.length > prev;
			velRef.current += added ? 95 : -55;
			setPullX(0.5);

			if (added && isPasswordMasked && value.length > 0) {
				setPeekIndex(value.length - 1);
				if (peekTimerRef.current !== null) window.clearTimeout(peekTimerRef.current);
				peekTimerRef.current = window.setTimeout(() => {
					setPeekIndex(null);
				}, 420);
			} else {
				setPeekIndex(null);
			}
		}
		ensureLoop();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [value.length, isPasswordMasked, phase]);

	// Deep V-slingshot pullback + cohesive rainbow arc launch on error (rejectTrigger)
	useEffect(() => {
		if (rejectTrigger === prevRejectRef.current) return;
		prevRejectRef.current = rejectTrigger;
		if (prefersReducedMotion()) {
			if (clearOnLaunch) onChangeRef.current("");
			return;
		}

		const boxH = 56;
		const sourceText = value.length > 0 ? value : "••••••••";
		const chars = Array.from(sourceText).slice(0, 24);
		const useDotBalls = isPasswordMasked;

		setPeekIndex(null);
		setPullChars(chars);
		setPullX(0.5);
		setPhase("pulling");
		setPullProgress(0);

		// Pull the cord deep down into a dramatic red V-slingshot (54px drop!)
		targetSagRef.current = 54;
		targetVBlendRef.current = 1;
		velRef.current = 240;
		ensureLoop();

		// Smoothly animate pullProgress from 0 → 1 during the 420ms tension build so dots slide into the V cradle
		const pullStart = performance.now();
		const pullDuration = 420;
		let pullAnimId = 0;
		const stepPull = (now: number) => {
			const p = Math.min(1, (now - pullStart) / pullDuration);
			setPullProgress(easeInOutCubic(p));
			if (p < 1) {
				pullAnimId = requestAnimationFrame(stepPull);
			}
		};
		pullAnimId = requestAnimationFrame(stepPull);

		const launchTimer = window.setTimeout(() => {
			cancelAnimationFrame(pullAnimId);
			setPhase("launching");
			targetSagRef.current = 0;
			targetVBlendRef.current = 0;
			// Violent upward slingshot snap!
			velRef.current = -1480;

			// Compute exact viewport screen coordinates from the input box so balls fly across the ENTIRE screen
			const rect = containerRef.current?.getBoundingClientRect();
			const originLeft = rect ? rect.left : 200;
			const originTop = rect ? rect.top : 240;
			const boxW = rect ? rect.width : width;
			const r = 12;
			const innerW = Math.max(40, boxW - r * 2);

			const count = Math.max(1, chars.length);
			const spawned: BallParticle[] = chars.map((ch, idx) => {
				const t = count === 1 ? 0.5 : idx / (count - 1);
				// Position along the taut V-cradle where the dot sat right before launch
				const cradleT = 0.24 + t * 0.52;
				const localX = r + cradleT * innerW;
				const localY = boxH + cordYAt(cradleT, Math.max(42, sagRef.current), 1) - 10;

				// Cohesive symmetrical rainbow arc fan-out (matching Frames 018–024 of CERTO.mp4!)
				const centered = t - 0.5; // -0.5 to +0.5
				const arcShape = 1 - Math.pow(centered * 2, 2); // 1 at center, 0 at edges
				const vx = centered * 640 + (Math.random() - 0.5) * 28;
				const vy = -(700 + arcShape * 240 + (Math.random() - 0.5) * 24);

				return {
					id: ++particleIdRef.current,
					char: useDotBalls ? "•" : ch,
					x: originLeft + localX,
					y: originTop + localY,
					vx,
					vy,
					rot: 0,
					vrot: useDotBalls ? 0 : (Math.random() - 0.5) * 420,
					age: 0,
					opacity: 1,
					isDot: useDotBalls,
					size: useDotBalls ? 11 : 15,
				};
			});

			particlesRef.current = [...particlesRef.current, ...spawned];
			setParticles(particlesRef.current);
			setPullChars([]);

			if (clearOnLaunch) {
				onChangeRef.current("");
				requestAnimationFrame(() => inputRef.current?.focus());
			}
			ensureLoop();
		}, pullDuration);

		const settleTimer = window.setTimeout(() => {
			setPhase("idle");
		}, 920);

		return () => {
			cancelAnimationFrame(pullAnimId);
			window.clearTimeout(launchTimer);
			window.clearTimeout(settleTimer);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [rejectTrigger]);

	// Interactive manual drag on the elastic bottom cord
	function onCordPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
		if (prefersReducedMotion() || phase !== "idle") return;
		const rect = containerRef.current?.getBoundingClientRect();
		if (!rect) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		draggingRef.current = true;
		const startY = e.clientY;
		const startSag = sagRef.current;

		const onMove = (ev: PointerEvent) => {
			const dy = Math.max(-12, Math.min(48, startSag + (ev.clientY - startY)));
			const rx = Math.min(0.88, Math.max(0.12, (ev.clientX - rect.left) / rect.width));
			sagRef.current = dy;
			velRef.current = 0;
			setPullX(rx);
			setSag(dy);
		};

		const onUp = () => {
			draggingRef.current = false;
			const weightSag = isPasswordMasked ? Math.min(18, value.length * 1.15) : Math.min(7, value.length * 0.3);
			targetSagRef.current = weightSag;
			ensureLoop();
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
		};

		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
	}

	const boxH = 56;
	const r = 12;
	const innerW = Math.max(40, width - r * 2);
	const isRed = hasError || status === "error" || phase === "pulling" || phase === "launching";
	const isGreen = status === "success";

	const hasActiveCord = isGreen || isRed || focused || Math.abs(sag) > 1.5;
	const cordColor = isGreen
		? "#4ade80"
		: isRed
			? "#E51923"
			: focused
				? "#E51923"
				: "currentColor";

	// Build unified SVG path for the rounded box + elastic bottom cord
	const ctrlX = r + innerW * pullX;
	const apexY = boxH + sag;
	// Smoothly blend bottom path between quadratic hammock and sharp V-slingshot
	const buildBottomSegment = (xStart: number, xEnd: number) => {
		if (vBlend > 0.04) {
			const midX = width * 0.5;
			const qCtrlY = boxH + sag * 2;
			const vShoulderY = boxH + sag * 0.94;
			const leftShoulderX = midX - 10;
			const rightShoulderX = midX + 10;
			// Blend control points for smooth morph from curve → taut V
			const lx = midX * (1 - vBlend) + leftShoulderX * vBlend;
			const rx = midX * (1 - vBlend) + rightShoulderX * vBlend;
			const sy = qCtrlY * (1 - vBlend) + vShoulderY * vBlend;
			const ay = (boxH + sag) * (1 - vBlend) + (apexY + 2) * vBlend;
			return `L ${lx.toFixed(1)} ${sy.toFixed(1)} Q ${midX.toFixed(1)} ${ay.toFixed(1)} ${rx.toFixed(1)} ${sy.toFixed(1)} L ${xEnd.toFixed(1)} ${boxH}`;
		}
		return `Q ${ctrlX.toFixed(1)} ${(boxH + sag * 2).toFixed(1)} ${xEnd.toFixed(1)} ${boxH}`;
	};

	const bottomCordPath = `M ${r} ${boxH} ${buildBottomSegment(r, width - r)}`;
	const fullBoxFillPath = [
		`M ${r} 0.75`,
		`L ${width - r} 0.75`,
		`Q ${width - 0.75} 0.75 ${width - 0.75} ${r}`,
		`L ${width - 0.75} ${boxH - r}`,
		`Q ${width - 0.75} ${boxH} ${width - r} ${boxH}`,
		// Reverse bottom cord back to left
		vBlend > 0.04
			? `L ${(width * 0.5 + 10).toFixed(1)} ${(boxH + sag * 0.94).toFixed(1)} Q ${(width * 0.5).toFixed(1)} ${(apexY + 2).toFixed(1)} ${(width * 0.5 - 10).toFixed(1)} ${(boxH + sag * 0.94).toFixed(1)} L ${r} ${boxH}`
			: `Q ${ctrlX.toFixed(1)} ${(boxH + sag * 2).toFixed(1)} ${r} ${boxH}`,
		`Q 0.75 ${boxH} 0.75 ${boxH - r}`,
		`L 0.75 ${r}`,
		`Q 0.75 0.75 ${r} 0.75`,
		"Z",
	].join(" ");

	// Top + side border path (subtle neutral frame, while bottom cord gets the vivid elastic stroke)
	const framePath = [
		`M ${r} ${boxH}`,
		`Q 0.75 ${boxH} 0.75 ${boxH - r}`,
		`L 0.75 ${r}`,
		`Q 0.75 0.75 ${r} 0.75`,
		`L ${width - r} 0.75`,
		`Q ${width - 0.75} 0.75 ${width - 0.75} ${r}`,
		`L ${width - 0.75} ${boxH - r}`,
		`Q ${width - 0.75} ${boxH} ${width - r} ${boxH}`,
	].join(" ");

	// Compute live password dots sitting on the curve (idle typing OR pulling into the V cradle)
	const renderLivePasswordDots = isPasswordMasked && (value.length > 0 || phase === "pulling");
	const displayChars = phase === "pulling" ? pullChars : Array.from(value).slice(0, 26);

	return (
		<div className="relative select-none">
			{/* Clean top label row (with optional right-aligned link) */}
			<div className="mb-1.5 flex items-center justify-between gap-2">
				<label
					htmlFor={id}
					className={`block text-[13px] font-medium transition-colors duration-150 ${
						isGreen
							? "text-[#16a34a] dark:text-[#4ade80]"
							: isRed
								? "text-[#E51923] dark:text-[#ff7b82]"
								: focused
									? "text-[#1f1f1f] dark:text-[#f3f4f6]"
									: "text-[#444746] dark:text-[#c4c7c5]"
					}`}
				>
					{label}
				</label>
				{labelRight}
			</div>

			{/* Rounded box + elastic bottom SVG container */}
			<div ref={containerRef} className="relative h-[56px] w-full overflow-visible">
				{/* Unified SVG Box + Elastic Cord */}
				<svg
					width={width}
					height={boxH + 74}
					viewBox={`0 0 ${width} ${boxH + 74}`}
					className="pointer-events-none absolute top-0 left-0 w-full overflow-visible"
					aria-hidden="true"
				>
					{/* Translucent box interior that stretches seamlessly with the bottom cord */}
					<path
						d={fullBoxFillPath}
						className={
							focused
								? "fill-black/[0.03] dark:fill-white/[0.05]"
								: "fill-black/[0.02] dark:fill-white/[0.035]"
						}
					/>
					{/* Top, left, right rounded border — matches E-mail field 1:1 */}
					<path
						d={framePath}
						fill="none"
						stroke="currentColor"
						strokeWidth={1}
						className={
							focused
								? "text-black/[0.28] dark:text-white/[0.28]"
								: "text-black/[0.15] dark:text-white/[0.14]"
						}
					/>
					{/* Elastic bottom cord — identical to border at rest, vivid on focus/pull */}
					<path
						d={bottomCordPath}
						fill="none"
						stroke={cordColor}
						strokeWidth={hasActiveCord ? 2.2 : 1}
						strokeLinecap="round"
						strokeLinejoin="round"
						className={hasActiveCord ? undefined : "text-black/[0.15] dark:text-white/[0.14]"}
					/>
				</svg>

				{/* Real accessible input */}
				<input
					ref={inputRef}
					id={id}
					name={name}
					type={effectiveType}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					onFocus={() => setFocused(true)}
					onBlur={() => setFocused(false)}
					placeholder=" "
					autoComplete={autoComplete}
					autoFocus={autoFocus}
					inputMode={inputMode}
					autoCapitalize={autoCapitalize}
					autoCorrect={autoCorrect}
					spellCheck={spellCheck}
					required={required}
					aria-invalid={hasError ? true : undefined}
					aria-describedby={hasError ? errorId : undefined}
					className={`relative z-10 h-[56px] w-full bg-transparent px-4 ${
						showPasswordToggle ? "pr-12" : "pr-4"
					} text-base outline-none ${
						isPasswordMasked || phase === "pulling"
							? "text-transparent caret-transparent selection:bg-transparent"
							: "text-[#1f1f1f] dark:text-[#f3f4f6]"
					}`}
				/>

				{/* Crisp white password dots riding directly along the live elastic curve */}
				{renderLivePasswordDots && (
					<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-visible">
						{displayChars.map((ch, idx) => {
							const count = Math.max(1, displayChars.length);
							const maxSpan = Math.max(40, width - (showPasswordToggle ? 64 : 36));
							const spacing = Math.min(13.5, maxSpan / Math.max(1, count));
							const normalX = 16 + idx * spacing;

							// During pullback, dots smoothly slide down and bunch into the taut V-slingshot cradle!
							let x = normalX;
							let y: number;
							if (phase === "pulling") {
								const t = count === 1 ? 0.5 : idx / (count - 1);
								const cradleT = 0.24 + t * 0.52;
								const targetX = r + cradleT * innerW;
								x = normalX + (targetX - normalX) * pullProgress;
								const normX = Math.min(1, Math.max(0, (x - r) / innerW));
								const cordY = boxH + cordYAt(normX, sag, vBlend);
								// Rest directly on top of the stretched red V-cord
								const restY = 24 + cordYAt(normX, sag, 0) * 0.45;
								y = restY + (cordY - 12 - restY) * pullProgress;
							} else {
								const normX = Math.min(1, Math.max(0, (x - r) / innerW));
								const curveDrop = cordYAt(normX, sag, 0);
								// Ride smoothly with the hammock weight
								y = 25 + curveDrop * 0.62;
							}

							const isPeeking = phase === "idle" && peekIndex === idx;

							return (
								<span
									key={idx}
									style={{
										transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`,
									}}
									className={
										isPeeking
											? "absolute top-0 left-0 -mt-1.5 text-[15px] font-medium leading-none text-[#1f1f1f] dark:text-[#ffffff]"
											: "absolute top-0 left-0 h-[8px] w-[8px] rounded-full bg-[#1f1f1f] shadow-[0_1px_4px_rgba(0,0,0,0.2)] dark:bg-[#ffffff] dark:shadow-[0_0_8px_rgba(255,255,255,0.45)]"
									}
								>
									{isPeeking ? ch : null}
								</span>
							);
						})}

						{/* Subtle blinking caret after the last dot when focused */}
						{focused && phase === "idle" && (
							<span
								style={{
									transform: `translate3d(${(
										16 +
										displayChars.length *
											Math.min(
												13.5,
												Math.max(40, width - (showPasswordToggle ? 64 : 36)) /
													Math.max(1, displayChars.length),
											) +
										4
									).toFixed(1)}px, ${(
										20 +
										cordYAt(
											Math.min(
												1,
												Math.max(
													0,
													(16 + displayChars.length * 13.5 - r) / innerW,
												),
											),
											sag,
											0,
										) *
											0.55
									).toFixed(1)}px, 0)`,
								}}
								className="absolute top-0 left-0 h-[18px] w-[1.5px] animate-pulse bg-[#E51923] dark:bg-[#ffffff]/80"
							/>
						)}
					</div>
				)}

				{/* Blinking caret for empty focused password field */}
				{isPasswordMasked && value.length === 0 && focused && phase === "idle" && (
					<span
						aria-hidden="true"
						className="pointer-events-none absolute top-[19px] left-4 z-20 h-[18px] w-[1.5px] animate-pulse bg-[#E51923] dark:bg-[#ffffff]/80"
					/>
				)}

				{/* Non-password text riding the V-cord during pullback */}
				{!isPasswordMasked && phase === "pulling" && pullChars.length > 0 && (
					<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-visible">
						{pullChars.map((ch, idx) => {
							const count = Math.max(1, pullChars.length);
							const normalX = Math.min(width - 24, 16 + idx * 9.5);
							const t = count === 1 ? 0.5 : idx / (count - 1);
							const cradleT = 0.22 + t * 0.56;
							const targetX = r + cradleT * innerW;
							const x = normalX + (targetX - normalX) * pullProgress;
							const normX = Math.min(1, Math.max(0, (x - r) / innerW));
							const y = 20 + (boxH + cordYAt(normX, sag, vBlend) - 34) * pullProgress;
							return (
								<span
									key={idx}
									style={{ transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)` }}
									className="absolute top-0 left-0 text-[15px] font-medium text-[#E51923] dark:text-[#ff7b82]"
								>
									{ch}
								</span>
							);
						})}
					</div>
				)}

				{/* Inline show/hide password eye icon (matching CERTO.mp4) */}
				{showPasswordToggle && type === "password" && (
					<button
						type="button"
						tabIndex={-1}
						onClick={() => setRevealed((v) => !v)}
						aria-label={revealed ? "Ocultar senha" : "Mostrar senha"}
						className="absolute top-1/2 right-3 z-20 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#5f6368] transition-colors hover:bg-black/5 hover:text-[#1f1f1f] dark:text-[#9ca3af] dark:hover:bg-[#ffffff]/10 dark:hover:text-[#ffffff]"
					>
						{revealed ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}
					</button>
				)}

				{/* Interactive grab handle right on the elastic bottom cord (touch-none for mobile) */}
				<div
					onPointerDown={onCordPointerDown}
					className="absolute right-3 -bottom-2.5 left-3 z-20 h-5 cursor-grab touch-none active:cursor-grabbing"
				/>
			</div>

			{/* Full-viewport ballistic portal so launched spheres fly above the card and bounce off the bottom of the screen! */}
			{mounted &&
				particles.length > 0 &&
				createPortal(
					<div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[120] overflow-hidden">
						{particles.map((p) => (
							<span
								key={p.id}
								style={{
									transform: `translate3d(${(p.x - p.size / 2).toFixed(1)}px, ${(p.y - p.size / 2).toFixed(1)}px, 0) rotate(${p.rot.toFixed(1)}deg)`,
									opacity: p.opacity,
									width: p.isDot ? `${p.size}px` : undefined,
									height: p.isDot ? `${p.size}px` : undefined,
								}}
								className={
									p.isDot
										? "absolute top-0 left-0 rounded-full bg-[#1f1f1f] shadow-[0_3px_10px_rgba(0,0,0,0.28)] dark:bg-[#ffffff] dark:shadow-[0_0_14px_rgba(255,255,255,0.65)]"
										: "absolute top-0 left-0 text-base font-semibold text-[#E51923] dark:text-[#ff7b82]"
								}
							>
								{p.isDot ? null : p.char}
							</span>
						))}
					</div>,
					document.body,
				)}
		</div>
	);
}

/**
 * Full-screen Overmail Success Morph (faithful to CERTO.mp4 Frames 043–058):
 * 1. Green smiling U-arc rises with all white password dots nestled inside it.
 * 2. The U-arc curls smoothly 360° into a complete luminous circle while the dots wrap around.
 * 3. The dots coalesce into a crisp white checkmark (✓) inside the circle.
 * 4. The ring expands outward like a circular portal opening straight into /inbox.
 */
export function SlingshotSuccessOverlay({
	open,
	label,
	dotCount = 12,
}: {
	open: boolean;
	label: string;
	dotCount?: number;
}) {
	const [elapsed, setElapsed] = useState(0);

	useEffect(() => {
		if (!open) {
			setElapsed(0);
			return;
		}
		if (prefersReducedMotion()) {
			setElapsed(1000);
			return;
		}
		let rafId = 0;
		const start = performance.now();
		const loop = (now: number) => {
			const ms = now - start;
			setElapsed(ms);
			if (ms < 1650) {
				rafId = requestAnimationFrame(loop);
			}
		};
		rafId = requestAnimationFrame(loop);
		return () => cancelAnimationFrame(rafId);
	}, [open]);

	if (!open) return null;

	// Timeline (ms):
	// 0..320   : U-arc enters smoothly with dots cradling inside
	// 320..760 : U-arc curls into full 360° circle (radius 105 -> 56, span 118° -> 360°)
	// 760..1080: Dots coalesce & fade into crisp white checkmark drawing inside the ring
	// 1160..1600: Checkmark fades, ring expands outward into a full-screen portal!
	const enterP = easeOutCubic(elapsed / 280);
	const curlP = easeInOutCubic((elapsed - 260) / 480);
	const checkP = easeOutCubic((elapsed - 740) / 280);
	const portalP = easeInOutCubic((elapsed - 1160) / 420);

	const radius = 112 * (1 - curlP) + 56 * curlP;
	// Center Y adjusts so the bottom of the large U-arc stays visually centered while curling into the ring
	const centerY = 160 - (1 - curlP) * 56;
	const centerX = 160;

	// Arc sweeps symmetrically around bottom (+90 deg = PI/2)
	const halfAngle = ((58 + curlP * 122) * Math.PI) / 180; // 58° -> 180° (full circle!)
	const startAngle = Math.PI / 2 - halfAngle;
	const endAngle = Math.PI / 2 + halfAngle;

	const startX = centerX + radius * Math.cos(startAngle);
	const startY = centerY + radius * Math.sin(startAngle);
	const endX = centerX + radius * Math.cos(endAngle);
	const endY = centerY + radius * Math.sin(endAngle);
	const largeArc = halfAngle * 2 > Math.PI ? 1 : 0;

	const isFullCircle = curlP >= 0.995;
	const dotsCount = Math.max(8, Math.min(18, dotCount));
	const dotsOpacity = Math.max(0, 1 - checkP * 1.35) * enterP;
	const checkOpacity = checkP * (1 - Math.min(1, portalP * 2.5));
	const ringScale = 1 + portalP * 19;
	const backdropOpacity = Math.min(1, enterP * 1.2) * (1 - Math.max(0, (portalP - 0.35) / 0.65));

	return (
		<div
			role="status"
			aria-live="polite"
			style={{ opacity: Math.max(0, backdropOpacity) }}
			className="fixed inset-0 z-[130] flex flex-col items-center justify-center bg-[#f0f4f9]/95 backdrop-blur-md dark:bg-[#0e0e0e]/95"
		>
			<div
				style={{
					transform: `scale(${ringScale.toFixed(3)})`,
					opacity: Math.max(0, 1 - Math.max(0, (portalP - 0.65) / 0.35)),
				}}
				className="relative flex h-[320px] w-[320px] items-center justify-center"
			>
				<svg viewBox="0 0 320 320" className="h-[320px] w-[320px] overflow-visible">
					{/* Curling green U-arc -> 360° circle */}
					{isFullCircle ? (
						<circle
							cx={centerX}
							cy={centerY}
							r={radius}
							fill="rgba(74, 222, 128, 0.08)"
							stroke="#4ade80"
							strokeWidth={3.5}
						/>
					) : (
						<path
							d={`M ${startX.toFixed(2)} ${startY.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArc} 1 ${endX.toFixed(2)} ${endY.toFixed(2)}`}
							fill="none"
							stroke="#4ade80"
							strokeWidth={3.5}
							strokeLinecap="round"
						/>
					)}

					{/* White password dots riding inside the curling arc, then converging into the checkmark */}
					{dotsOpacity > 0.02 &&
						Array.from({ length: dotsCount }).map((_, idx) => {
							const t = dotsCount === 1 ? 0.5 : idx / (dotsCount - 1);
							// Span slightly narrower than the arc so dots sit neatly nestled inside
							const dotHalf = halfAngle * (0.72 + curlP * 0.16);
							const angle = Math.PI / 2 - dotHalf + t * dotHalf * 2;
							const dotR = radius - 9;
							const cx = centerX + dotR * Math.cos(angle);
							const cy = centerY + dotR * Math.sin(angle);
							// Pull gently toward center as checkmark emerges
							const finalX = cx + (centerX - cx) * checkP * 0.55;
							const finalY = cy + (centerY - cy) * checkP * 0.55;
							return (
								<circle
									key={idx}
									cx={finalX}
									cy={finalY}
									r={Math.max(1.5, 4.2 * (1 - checkP * 0.5))}
									className="fill-[#1f1f1f] dark:fill-[#ffffff]"
									style={{ opacity: dotsOpacity }}
								/>
							);
						})}

					{/* Crisp white checkmark emerging inside the green ring */}
					{checkOpacity > 0.01 && (
						<path
							d="M 139 161 L 154 176 L 184 144"
							fill="none"
							className="stroke-[#1f1f1f] dark:stroke-[#ffffff]"
							strokeWidth={5}
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeDasharray={68}
							strokeDashoffset={(68 * (1 - checkP)).toFixed(1)}
							style={{ opacity: checkOpacity }}
						/>
					)}
				</svg>
			</div>

			<p
				style={{ opacity: Math.max(0, enterP * (1 - portalP * 3)) }}
				className="-mt-12 text-sm font-medium text-[#444746] dark:text-[#c4c7c5]"
			>
				{label}
			</p>
		</div>
	);
}
