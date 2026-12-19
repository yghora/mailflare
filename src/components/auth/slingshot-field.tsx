"use client";

import { useEffect, useRef, useState, type HTMLAttributes, type PointerEvent as ReactPointerEvent } from "react";

type Particle = {
	id: number;
	char: string;
	x: number;
	y: number;
	vx: number;
	vy: number;
	rot: number;
	vrot: number;
	opacity: number;
	isDot: boolean;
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
	/** Increment this counter to trigger the elastic pullback + ballistic slingshot launch. */
	rejectTrigger?: number;
	/** When true (e.g. password), clears the field at the exact moment the slingshot launches the dots. */
	clearOnLaunch?: boolean;
	/** Visual phase accent when checking or succeeding. */
	status?: "idle" | "checking" | "error" | "success";
};

function prefersReducedMotion(): boolean {
	if (typeof window === "undefined") return false;
	return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

/**
 * Overmail Slingshot Input Field:
 * - Elastic SVG bottom cord driven by real 60fps damped spring physics.
 * - Gentle tactile pluck on keystrokes + interactive manual drag-to-pull on the cord.
 * - On error (rejectTrigger), the cord turns Overmail Red (#E51923), pulls back curving
 *   the password dots/characters along the elastic line, then snaps upward and launches
 *   them off the card along parabolic gravity arcs.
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
}: SlingshotFieldProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	const [focused, setFocused] = useState(false);
	const [width, setWidth] = useState(360);
	const [sag, setSag] = useState(0);
	const [pullX, setPullX] = useState(0.5);
	const [phase, setPhase] = useState<"idle" | "pulling" | "launching">("idle");
	const [curvedChars, setCurvedChars] = useState<string[]>([]);
	const [particles, setParticles] = useState<Particle[]>([]);

	// Live physics state kept in refs for 60fps rAF without React re-render overhead per tick
	const sagRef = useRef(0);
	const velRef = useRef(0);
	const targetSagRef = useRef(0);
	const draggingRef = useRef(false);
	const rafRef = useRef<number | null>(null);
	const lastTimeRef = useRef<number>(0);
	const particlesRef = useRef<Particle[]>([]);
	const particleIdRef = useRef(0);
	const prevValueLenRef = useRef(value.length);
	const prevRejectRef = useRef(rejectTrigger);
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;

	// Track container width accurately for crisp SVG Bezier coordinates
	useEffect(() => {
		const el = containerRef.current;
		if (!el) return;
		const update = () => setWidth(Math.max(180, el.clientWidth));
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	// Core 60fps spring + ballistic particle loop
	const ensureLoop = () => {
		if (rafRef.current !== null) return;
		lastTimeRef.current = performance.now();

		const tick = (now: number) => {
			const dt = Math.min(0.032, Math.max(0.001, (now - lastTimeRef.current) / 1000));
			lastTimeRef.current = now;

			// 1. Damped harmonic spring for the elastic cord
			if (!draggingRef.current) {
				const stiffness = 340;
				const damping = 15;
				const force = -stiffness * (sagRef.current - targetSagRef.current) - damping * velRef.current;
				velRef.current += force * dt;
				sagRef.current += velRef.current * dt;
				setSag(sagRef.current);
			}

			// 2. Ballistic gravity integration for launched dots/characters
			let aliveParticles = false;
			if (particlesRef.current.length > 0) {
				const next: Particle[] = [];
				for (const p of particlesRef.current) {
					const ny = p.y + p.vy * dt;
					const nx = p.x + p.vx * dt;
					const nvy = p.vy + 1850 * dt; // crisp arcade gravity
					const nrot = p.rot + p.vrot * dt;
					const nOpacity = p.opacity - dt * 1.45;
					if (nOpacity > 0.02 && ny < 220 && ny > -380) {
						next.push({ ...p, x: nx, y: ny, vy: nvy, rot: nrot, opacity: nOpacity });
					}
				}
				particlesRef.current = next;
				setParticles(next);
				aliveParticles = next.length > 0;
			}

			const cordMoving =
				draggingRef.current ||
				Math.abs(sagRef.current - targetSagRef.current) > 0.15 ||
				Math.abs(velRef.current) > 0.4;

			if (cordMoving || aliveParticles) {
				rafRef.current = requestAnimationFrame(tick);
			} else {
				sagRef.current = targetSagRef.current;
				velRef.current = 0;
				setSag(targetSagRef.current);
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

	// Subtle tactile pluck whenever the user types or deletes
	useEffect(() => {
		const prev = prevValueLenRef.current;
		prevValueLenRef.current = value.length;
		if (prev === value.length || prefersReducedMotion() || phase !== "idle") return;
		const delta = value.length > prev ? 1 : -0.6;
		velRef.current += delta * 115;
		setPullX(Math.min(0.88, Math.max(0.14, (value.length * 10) / Math.max(200, width))));
		ensureLoop();
	}, [value.length, width, phase]);

	// Slingshot pullback + ballistic launch when server rejects email or password
	useEffect(() => {
		if (rejectTrigger === prevRejectRef.current) return;
		prevRejectRef.current = rejectTrigger;
		if (prefersReducedMotion()) {
			if (clearOnLaunch) onChangeRef.current("");
			return;
		}

		const isPassword = type === "password";
		const sourceText = value.length > 0 ? value : "••••••";
		const chars = Array.from(sourceText).slice(0, 26);

		setCurvedChars(chars);
		setPullX(0.5);
		setPhase("pulling");
		targetSagRef.current = 32;
		velRef.current = 180;
		ensureLoop();

		const launchTimer = window.setTimeout(() => {
			setPhase("launching");
			targetSagRef.current = 0;
			// Violent upward recoil of the elastic cord
			velRef.current = -760;

			// Spawn ballistic particles along the stretched curve
			const count = Math.max(1, chars.length);
			const spacing = isPassword ? 13 : 10;
			const startX = 16;
			const spawned: Particle[] = chars.map((ch, idx) => {
				const t = count === 1 ? 0.5 : idx / (count - 1);
				const x = Math.min(width - 20, startX + idx * spacing);
				// Parabolic curve offset at t along the quadratic Bezier
				const curveDrop = 4 * t * (1 - t) * 28;
				const spread = (t - 0.5) * 420 + (Math.random() - 0.5) * 90;
				const upward = -(520 + (1 - Math.abs(t - 0.5) * 1.4) * 280 + Math.random() * 140);
				return {
					id: ++particleIdRef.current,
					char: isPassword ? "•" : ch,
					x,
					y: 28 + curveDrop,
					vx: spread,
					vy: upward,
					rot: 0,
					vrot: (Math.random() - 0.5) * 520,
					opacity: 1,
					isDot: isPassword,
				};
			});

			particlesRef.current = [...particlesRef.current, ...spawned];
			setParticles(particlesRef.current);
			setCurvedChars([]);

			if (clearOnLaunch) {
				onChangeRef.current("");
				requestAnimationFrame(() => inputRef.current?.focus());
			}
			ensureLoop();
		}, 250);

		const settleTimer = window.setTimeout(() => {
			setPhase("idle");
		}, 780);

		return () => {
			window.clearTimeout(launchTimer);
			window.clearTimeout(settleTimer);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [rejectTrigger]);

	// Interactive manual drag on the elastic cord (fun Overmail signature touch)
	function onCordPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
		if (prefersReducedMotion() || phase !== "idle") return;
		const rect = containerRef.current?.getBoundingClientRect();
		if (!rect) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		draggingRef.current = true;
		const startY = e.clientY;

		const onMove = (ev: PointerEvent) => {
			const dy = Math.max(-14, Math.min(34, ev.clientY - startY));
			const rx = Math.min(0.9, Math.max(0.1, (ev.clientX - rect.left) / rect.width));
			sagRef.current = dy;
			velRef.current = 0;
			setPullX(rx);
			setSag(dy);
		};

		const onUp = () => {
			draggingRef.current = false;
			targetSagRef.current = 0;
			ensureLoop();
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
		};

		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
	}

	const isFloating = focused || value.length > 0 || phase === "pulling";
	const isRed = hasError || status === "error" || phase === "pulling" || phase === "launching";
	const isGreen = status === "success";
	const cordColor = isGreen
		? "#10b981"
		: isRed
			? "#E51923"
			: focused
				? "#E51923"
				: "currentColor";

	const baseY = 14;
	const ctrlX = width * pullX;
	const ctrlY = baseY + sag * 1.45;
	const isPasswordType = type === "password";

	return (
		<div ref={containerRef} className="relative select-none">
			{/* Ballistic particle layer (overflow visible so dots fly out of the field!) */}
			{particles.length > 0 && (
				<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 overflow-visible">
					{particles.map((p) => (
						<span
							key={p.id}
							style={{
								transform: `translate3d(${p.x}px, ${p.y}px, 0) rotate(${p.rot}deg)`,
								opacity: p.opacity,
							}}
							className={
								p.isDot
									? "absolute top-0 left-0 h-2.5 w-2.5 rounded-full bg-[#E51923] shadow-[0_0_8px_rgba(229,25,35,0.6)] dark:bg-[#ff7b82]"
									: "absolute top-0 left-0 text-base font-semibold text-[#E51923] dark:text-[#ff7b82]"
							}
						>
							{p.isDot ? null : p.char}
						</span>
					))}
				</div>
			)}

			{/* Input container: sleek Material 3 top/side frame + elastic slingshot bottom */}
			<div
				className={`relative rounded-t-[8px] transition-colors duration-150 ${
					focused
						? "bg-black/[0.025] dark:bg-white/[0.04]"
						: "bg-black/[0.015] hover:bg-black/[0.03] dark:bg-white/[0.025] dark:hover:bg-white/[0.045]"
				}`}
			>
				<input
					ref={inputRef}
					id={id}
					name={name}
					type={type}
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
					className={`peer h-14 w-full bg-transparent px-4 pt-4 pb-1 text-base outline-none transition-opacity duration-100 ${
						phase === "pulling"
							? "text-transparent caret-transparent"
							: "text-[#1f1f1f] dark:text-[#e3e3e3]"
					}`}
				/>

				{/* Curved characters/dots riding the elastic cord during the slingshot pullback */}
				{phase === "pulling" && curvedChars.length > 0 && (
					<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-visible">
						{curvedChars.map((ch, idx) => {
							const count = Math.max(1, curvedChars.length);
							const t = count === 1 ? 0.5 : idx / (count - 1);
							const spacing = isPasswordType ? 13 : 9.5;
							const x = Math.min(width - 20, 16 + idx * spacing);
							const curveDrop = 4 * t * (1 - t) * sag * 0.72;
							return (
								<span
									key={idx}
									style={{ transform: `translate3d(${x}px, ${27 + curveDrop}px, 0)` }}
									className={
										isPasswordType
											? "absolute top-0 left-0 h-2 w-2 rounded-full bg-[#E51923] dark:bg-[#ff7b82]"
											: "absolute top-0 left-0 text-base font-medium text-[#E51923] dark:text-[#ff7b82]"
									}
								>
									{isPasswordType ? null : ch}
								</span>
							);
						})}
					</div>
				)}

				{/* Floating label */}
				<label
					htmlFor={id}
					className={`pointer-events-none absolute left-4 transition-all duration-150 ${
						isFloating ? "top-1.5 text-[11px] font-medium" : "top-1/2 -translate-y-1/2 text-base"
					} ${
						isGreen
							? "text-[#10b981]"
							: isRed
								? "text-[#E51923] dark:text-[#ff7b82]"
								: focused
									? "text-[#E51923] dark:text-[#ff7b82]"
									: "text-[#444746] dark:text-[#c4c7c5]"
					}`}
				>
					{label}
				</label>

				{/* Interactive elastic SVG bottom cord */}
				<div
					onPointerDown={onCordPointerDown}
					className="relative -mt-[14px] h-[28px] w-full cursor-grab active:cursor-grabbing text-[#747775] dark:text-[#8e918f]"
				>
					<svg
						width={width}
						height={64}
						viewBox={`0 0 ${width} 64`}
						className="pointer-events-none absolute top-0 left-0 w-full overflow-visible"
						aria-hidden="true"
					>
						<path
							d={`M 0 ${baseY} Q ${ctrlX} ${ctrlY} ${width} ${baseY}`}
							fill="none"
							stroke={cordColor}
							strokeWidth={focused || isRed || isGreen || Math.abs(sag) > 1 ? 2.5 : 1.5}
							strokeLinecap="round"
						/>
					</svg>
				</div>
			</div>
		</div>
	);
}

/**
 * Full-screen Overmail Success Ring-Check Portal:
 * Morphs into a crisp check ring and smoothly opens like a window into /inbox.
 */
export function SlingshotSuccessOverlay({ open, label }: { open: boolean; label: string }) {
	const [expand, setExpand] = useState(false);

	useEffect(() => {
		if (!open) {
			setExpand(false);
			return;
		}
		if (prefersReducedMotion()) return;
		const timer = window.setTimeout(() => setExpand(true), 420);
		return () => window.clearTimeout(timer);
	}, [open]);

	if (!open) return null;

	return (
		<div
			role="status"
			aria-live="polite"
			className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#f0f4f9]/95 backdrop-blur-md transition-opacity duration-300 dark:bg-[#0e0e0e]/95"
		>
			<div
				className={`relative flex h-20 w-20 items-center justify-center rounded-full border-[3px] border-[#10b981] bg-[#10b981]/10 shadow-[0_0_40px_rgba(16,185,129,0.28)] transition-all duration-500 ease-out ${
					expand ? "scale-[16] opacity-0" : "scale-100 opacity-100"
				}`}
			>
				<svg
					viewBox="0 0 36 36"
					className="h-9 w-9 text-[#10b981]"
					fill="none"
					stroke="currentColor"
					strokeWidth="3.2"
					strokeLinecap="round"
					strokeLinejoin="round"
				>
					<path
						d="M8 18.5 L15 25.5 L28 11.5"
						className="animate-[dash_320ms_ease-out_forwards]"
						style={{ strokeDasharray: 40, strokeDashoffset: 0 }}
					/>
				</svg>
			</div>
			<p
				className={`mt-5 text-sm font-medium text-[#1f1f1f] transition-opacity duration-200 dark:text-[#e3e3e3] ${
					expand ? "opacity-0" : "opacity-100"
				}`}
			>
				{label}
			</p>
		</div>
	);
}
