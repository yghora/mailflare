"use client";

import { useEffect, useRef, useState } from "react";
import type { MascotCharacter } from "@/lib/mascot-notifier";
import { MalteseMascotSvg } from "./maltese-mascot-svg";

export interface OverMailMascotPlayerProps {
	character: MascotCharacter;
	className?: string;
	mode?: "alert" | "preview";
	triggerCount?: number;
	hovered?: boolean;
	onSourceResolved?: (source: "rive" | "png" | "svg") => void;
}

/**
 * State Machine numeric contracts for `dog.riv` and `cat.riv` (`MascotStateMachine`):
 * - `state`: 0 = Idle, 1 = Walk/Run, 2 = Jump, 3 = Spin 360°, 4 = Celebrate
 * - `expression`: 0 = Feliz, 1 = Rindo, 2 = Piscada, 3 = Olhos Fechados, 4 = Surpreso, 5 = Corado
 */
const RIVE_STATE = {
	IDLE: 0,
	WALK: 1,
	JUMP: 2,
	SPIN: 3,
	CELEBRATE: 4,
} as const;

const RIVE_EXPR = {
	HAPPY: 0,
	LAUGH: 1,
	WINK: 2,
	CLOSED: 3,
	SURPRISED: 4,
	BLUSH: 5,
} as const;

const availabilityCache = new Map<string, boolean>();

async function checkAssetExists(url: string): Promise<boolean> {
	const cached = availabilityCache.get(url);
	if (cached !== undefined) return cached;
	try {
		const res = await fetch(url, { method: "HEAD", cache: "no-cache" });
		const ok = res.ok;
		availabilityCache.set(url, ok);
		return ok;
	} catch {
		availabilityCache.set(url, false);
		return false;
	}
}

interface RiveController {
	cleanup: () => void;
	fireTrigger: (name: string) => void;
	setBool: (name: string, value: boolean) => void;
	setNumber: (name: string, value: number) => void;
	hasInput: (name: string) => boolean;
}

/**
 * Rive-first mascot player for OverMail.
 * 1. Automatically loads `/mascots/dog.riv` or `/mascots/cat.riv` using `@rive-app/canvas`
 *    bound to State Machine `MascotStateMachine` (supports both numeric `state`/`expression`
 *    inputs from our studio rigs and legacy `alert`/`pet`/`isHovered` inputs).
 * 2. Falls back cleanly to `/mascots/dog.png` or `/mascots/cat.png` (transparent PNG art)
 *    with spring bounce if the `.riv` file isn't available.
 * 3. Falls back to the built-in vector SVG if neither asset exists yet.
 */
export function OverMailMascotPlayer({
	character,
	className = "h-32 w-32",
	mode = "alert",
	triggerCount = 0,
	hovered = false,
	onSourceResolved,
}: OverMailMascotPlayerProps) {
	const [source, setSource] = useState<"checking" | "rive" | "png" | "svg">("checking");
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const riveRef = useRef<RiveController | null>(null);
	const timersRef = useRef<number[]>([]);
	const isReactingRef = useRef(false);

	const rivUrl = `/mascots/${character}.riv`;
	const pngUrl = `/mascots/${character}.png`;

	const clearTimers = () => {
		for (const id of timersRef.current) {
			window.clearTimeout(id);
		}
		timersRef.current = [];
	};

	const schedule = (fn: () => void, ms: number) => {
		const id = window.setTimeout(fn, ms);
		timersRef.current.push(id);
	};

	useEffect(() => {
		let cancelled = false;
		setSource("checking");

		void (async () => {
			const hasRive = await checkAssetExists(rivUrl);
			if (cancelled) return;
			if (hasRive) {
				setSource("rive");
				onSourceResolved?.("rive");
				return;
			}
			const hasPng = await checkAssetExists(pngUrl);
			if (cancelled) return;
			const resolved = hasPng ? "png" : "svg";
			setSource(resolved);
			onSourceResolved?.(resolved);
		})();

		return () => {
			cancelled = true;
		};
	}, [rivUrl, pngUrl, onSourceResolved]);

	useEffect(() => {
		if (source !== "rive" || !canvasRef.current) return;
		let disposed = false;

		void (async () => {
			try {
				const riveModule = await import("@rive-app/canvas");
				if (disposed || !canvasRef.current) return;

				const canvas = canvasRef.current;
				const layout = new riveModule.Layout({
					fit: riveModule.Fit.Contain,
					alignment: riveModule.Alignment.BottomCenter,
				});

				const handleResize = () => {
					if (!disposed) instance.resizeDrawingSurfaceToCanvas();
				};

				const instance = new riveModule.Rive({
					src: rivUrl,
					canvas,
					stateMachines: "MascotStateMachine",
					autoBind: true,
					layout,
					autoplay: true,
					onLoad: () => {
						if (disposed) return;
						instance.resizeDrawingSurfaceToCanvas();

						const vmi = instance.viewModelInstance;
						const getInputs = () => instance.stateMachineInputs("MascotStateMachine") ?? [];
						const controller: RiveController = {
							cleanup: () => {
								window.removeEventListener("resize", handleResize);
								instance.cleanup();
							},
							fireTrigger: (name: string) => {
								const vmTrig = vmi?.trigger(name);
								if (vmTrig) {
									vmTrig.trigger();
									return;
								}
								const target = getInputs().find((i) => i.name === name);
								if (target && typeof target.fire === "function") target.fire();
							},
							setBool: (name: string, value: boolean) => {
								const vmBool = vmi?.boolean(name);
								if (vmBool) {
									vmBool.value = value;
									return;
								}
								const target = getInputs().find((i) => i.name === name);
								if (target) target.value = value;
							},
							setNumber: (name: string, value: number) => {
								const vmNum = vmi?.number(name);
								if (vmNum) {
									vmNum.value = value;
									return;
								}
								const target = getInputs().find((i) => i.name === name);
								if (target) target.value = value;
							},
							hasInput: (name: string) =>
								Boolean(vmi?.number(name) || vmi?.boolean(name) || vmi?.trigger(name)) ||
								getInputs().some((i) => i.name === name),
						};

						riveRef.current = controller;

						if (mode === "alert") {
							controller.fireTrigger("alert");
							if (controller.hasInput("state")) {
								isReactingRef.current = true;
								controller.setNumber("state", RIVE_STATE.JUMP);
								controller.setNumber("expression", RIVE_EXPR.LAUGH);

								schedule(() => {
									if (disposed) return;
									controller.setNumber("state", RIVE_STATE.CELEBRATE);
									controller.setNumber("expression", RIVE_EXPR.BLUSH);
								}, 1100);

								schedule(() => {
									if (disposed) return;
									controller.setNumber("state", RIVE_STATE.IDLE);
									controller.setNumber("expression", RIVE_EXPR.HAPPY);
									isReactingRef.current = false;
								}, 2600);
							}
						} else if (controller.hasInput("state")) {
							controller.setNumber("state", RIVE_STATE.IDLE);
							controller.setNumber("expression", RIVE_EXPR.HAPPY);
						}
					},
					onLoadError: () => {
						if (!disposed) setSource("png");
					},
				});

				window.addEventListener("resize", handleResize);

				riveRef.current = {
					cleanup: () => {
						window.removeEventListener("resize", handleResize);
						instance.cleanup();
					},
					fireTrigger: () => {},
					setBool: () => {},
					setNumber: () => {},
					hasInput: () => false,
				};
			} catch {
				if (!disposed) setSource("png");
			}
		})();

		return () => {
			disposed = true;
			clearTimers();
			isReactingRef.current = false;
			riveRef.current?.cleanup();
			riveRef.current = null;
		};
	}, [source, rivUrl, mode]);

	// Pet / click choreography
	useEffect(() => {
		if (source !== "rive" || triggerCount === 0) return;
		const ctrl = riveRef.current;
		if (!ctrl) return;

		ctrl.fireTrigger("pet");
		if (!ctrl.hasInput("state")) return;

		clearTimers();
		isReactingRef.current = true;

		const reactions = [
			{ state: RIVE_STATE.CELEBRATE, expr: RIVE_EXPR.BLUSH, duration: 1800 },
			{ state: RIVE_STATE.JUMP, expr: RIVE_EXPR.LAUGH, duration: 1500 },
			{ state: RIVE_STATE.SPIN, expr: RIVE_EXPR.WINK, duration: 1600 },
		];
		const reaction = reactions[(triggerCount - 1) % reactions.length];

		ctrl.setNumber("state", reaction.state);
		ctrl.setNumber("expression", reaction.expr);

		schedule(() => {
			ctrl.setNumber("state", RIVE_STATE.IDLE);
			ctrl.setNumber("expression", hovered ? RIVE_EXPR.WINK : RIVE_EXPR.HAPPY);
			isReactingRef.current = false;
		}, reaction.duration);
	}, [source, triggerCount, hovered]);

	// Hover expression feedback when idle
	useEffect(() => {
		if (source !== "rive") return;
		const ctrl = riveRef.current;
		if (!ctrl) return;

		ctrl.setBool("isHovered", hovered);
		if (ctrl.hasInput("expression") && !isReactingRef.current) {
			ctrl.setNumber("expression", hovered ? RIVE_EXPR.WINK : RIVE_EXPR.HAPPY);
		}
	}, [source, hovered]);

	if (source === "rive") {
		return <canvas ref={canvasRef} className={`${className} block`} />;
	}

	if (source === "png") {
		return (
			<img
				src={pngUrl}
				alt={character === "cat" ? "Mascote Gatinho OverMail" : "Mascote Cachorrinha OverMail"}
				className={`${className} overmail-dog-bounce object-contain select-none`}
				draggable={false}
			/>
		);
	}

	return <MalteseMascotSvg className={className} barking={true} showEnvelope={true} />;
}
