"use client";

import { useEffect, useRef, useState } from "react";
import type { MascotCharacter } from "@/lib/mascot-notifier";
import {
	MascotSvgRig,
	type MascotExpression,
	type MascotState,
} from "./mascot-svg-rig";

export type MascotEntranceKind = "vip_party" | "run_in" | "jump_in" | "spin_in" | "celebrate_in";

export interface OverMailMascotPlayerProps {
	character: MascotCharacter;
	className?: string;
	mode?: "alert" | "preview";
	isVip?: boolean;
	exiting?: boolean;
	triggerCount?: number;
	hovered?: boolean;
	entranceKey?: string;
	onEntranceResolved?: (kind: MascotEntranceKind) => void;
	onSourceResolved?: (source: "svg-rig") => void;
}

const COMMON_ENTRANCES: readonly Exclude<MascotEntranceKind, "vip_party">[] = [
	"run_in",
	"jump_in",
	"spin_in",
	"celebrate_in",
];

let lastCommonEntrance: Exclude<MascotEntranceKind, "vip_party"> | null = null;

function pickNonRepeatingCommonEntrance(): Exclude<MascotEntranceKind, "vip_party"> {
	const pool = COMMON_ENTRANCES.filter((item) => item !== lastCommonEntrance);
	const chosen = pool[Math.floor(Math.random() * pool.length)] ?? "run_in";
	lastCommonEntrance = chosen;
	return chosen;
}

/**
 * Native Articulated React SVG Mascot Player for OverMail.
 * - Zero Rive runtime/watermark, 0ms instant mount.
 * - VIP emails always trigger the full Festa VIP sequence (run-in -> jump -> spin 360 -> celebrate -> idle).
 * - Common emails randomly pick one of 4 entrances without repeating the previous one.
 * - Supports hover wink + head tilt, click pet reaction cycle, and smooth walk-out exit.
 */
export function OverMailMascotPlayer({
	character,
	className = "h-32 w-32",
	mode = "alert",
	isVip = false,
	exiting = false,
	triggerCount = 0,
	hovered = false,
	entranceKey = "default",
	onEntranceResolved,
	onSourceResolved,
}: OverMailMascotPlayerProps) {
	const [rigState, setRigState] = useState<MascotState>("idle");
	const [expression, setExpression] = useState<MascotExpression>("happy");
	const [facing, setFacing] = useState<"right" | "left">("right");
	const [motionClass, setMotionClass] = useState<string>("");

	const timersRef = useRef<number[]>([]);
	const isReactingRef = useRef(false);
	const prevTriggerRef = useRef(triggerCount);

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
		onSourceResolved?.("svg-rig");
	}, [onSourceResolved]);

	// Entrance choreography when alert mounts or changes message
	useEffect(() => {
		if (exiting) return;
		clearTimers();

		if (mode === "preview") {
			isReactingRef.current = false;
			setRigState("idle");
			setExpression(hovered ? "wink" : "happy");
			setFacing("right");
			setMotionClass("");
			return;
		}

		isReactingRef.current = true;
		const entrance: MascotEntranceKind = isVip ? "vip_party" : pickNonRepeatingCommonEntrance();
		onEntranceResolved?.(entrance);

		if (entrance === "vip_party") {
			// FESTA VIP: Run-in from right -> Jump + Laugh -> Spin 360 + Surprised -> Celebrate + Blush -> Idle
			setFacing("left");
			setRigState("walk");
			setExpression("happy");
			setMotionClass("om-rig-slide-in-right");

			schedule(() => {
				setFacing("right");
				setMotionClass("");
				setRigState("jump");
				setExpression("laugh");
			}, 560);

			schedule(() => {
				setRigState("spin");
				setExpression("surprised");
			}, 1540);

			schedule(() => {
				setRigState("celebrate");
				setExpression("blush");
			}, 2300);

			schedule(() => {
				setRigState("idle");
				setExpression("happy");
				isReactingRef.current = false;
			}, 3650);
		} else if (entrance === "run_in") {
			// 1) Enters trotting from right edge and brakes smiling
			setFacing("left");
			setRigState("walk");
			setExpression("happy");
			setMotionClass("om-rig-slide-in-right");

			schedule(() => {
				setFacing("right");
				setMotionClass("");
				setRigState("idle");
				setExpression("happy");
				isReactingRef.current = false;
			}, 600);
		} else if (entrance === "jump_in") {
			// 2) Appears jumping + laughing
			setFacing("right");
			setMotionClass("");
			setRigState("jump");
			setExpression("laugh");

			schedule(() => {
				setRigState("idle");
				setExpression("happy");
				isReactingRef.current = false;
			}, 1020);
		} else if (entrance === "spin_in") {
			// 3) 360° spin + wink
			setFacing("right");
			setMotionClass("");
			setRigState("spin");
			setExpression("wink");

			schedule(() => {
				setRigState("idle");
				setExpression("wink");
				schedule(() => {
					setExpression("happy");
					isReactingRef.current = false;
				}, 550);
			}, 780);
		} else {
			// 4) Quick celebration + blush
			setFacing("right");
			setMotionClass("");
			setRigState("celebrate");
			setExpression("blush");

			schedule(() => {
				setRigState("idle");
				setExpression("happy");
				isReactingRef.current = false;
			}, 1220);
		}

		return () => {
			clearTimers();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [mode, isVip, entranceKey]);

	// Exit / Auto-dismiss: walk smoothly out to the right (~500ms)
	useEffect(() => {
		if (!exiting) return;
		clearTimers();
		isReactingRef.current = true;
		setFacing("right");
		setRigState("walk");
		setExpression("happy");
		setMotionClass("om-rig-run-out-right");
	}, [exiting]);

	// Pet / click reaction cycle: Celebrate+Blush -> Jump+Laugh -> Spin+Wink
	useEffect(() => {
		if (exiting || triggerCount === 0 || triggerCount === prevTriggerRef.current) return;
		prevTriggerRef.current = triggerCount;

		clearTimers();
		isReactingRef.current = true;
		setFacing("right");
		setMotionClass("");

		const reactions: readonly { state: MascotState; expr: MascotExpression; duration: number }[] = [
			{ state: "celebrate", expr: "blush", duration: 1550 },
			{ state: "jump", expr: "laugh", duration: 1050 },
			{ state: "spin", expr: "wink", duration: 820 },
		];
		const reaction = reactions[(triggerCount - 1) % reactions.length];

		setRigState(reaction.state);
		setExpression(reaction.expr);

		schedule(() => {
			setRigState("idle");
			setExpression(hovered ? "wink" : "happy");
			isReactingRef.current = false;
		}, reaction.duration);
	}, [triggerCount, hovered, exiting]);

	// Hover wink + friendly head tilt while idle
	useEffect(() => {
		if (exiting || isReactingRef.current) return;
		if (rigState === "idle") {
			setExpression(hovered ? "wink" : "happy");
		}
	}, [hovered, rigState, exiting]);

	return (
		<div className={`${motionClass} inline-flex items-center justify-center`}>
			<MascotSvgRig
				character={character}
				state={rigState}
				expression={expression}
				hovered={hovered}
				facing={facing}
				className={className}
			/>
		</div>
	);
}
