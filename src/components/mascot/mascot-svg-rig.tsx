"use client";

import { memo, useEffect, useState } from "react";
import type { MascotCharacter } from "@/lib/mascot-notifier";
import type { CompactSvgPath, MascotPartsMap } from "./mascot-rig-data-dog";

export type MascotState = "idle" | "walk" | "jump" | "spin" | "celebrate" | "sleep";
export type MascotExpression = "happy" | "laugh" | "wink" | "closed" | "surprised" | "blush";

export interface MascotSvgRigProps {
	character: MascotCharacter;
	state: MascotState;
	expression: MascotExpression;
	hovered?: boolean;
	facing?: "right" | "left";
	className?: string;
}

interface CharacterConfig {
	neckBridgeColor: string;
	irisColor: string;
	pupilColor: string;
	faceStroke: string;
	mouthStroke: string;
	lidColor: string;
	eyeSize: [number, number];
	eyeL: [number, number];
	eyeR: [number, number];
	browL: [number, number];
	browR: [number, number];
	mouth: [number, number];
	blushL: [number, number];
	blushR: [number, number];
	frontNeck: [number, number];
	frontEarL: [number, number];
	frontEarR: [number, number];
	frontTail: [number, number];
	profTorso: [number, number];
	profNeck: [number, number];
	profEarL: [number, number];
	profEarR: [number, number];
	profTail: [number, number];
	profTongue?: [number, number];
	profLegFL: [number, number];
	profLegFR: [number, number];
	profLegBL: [number, number];
	profLegBR: [number, number];
	celebNeck: [number, number];
	celebHeadScale: number;
	celebHeadRotDeg: number;
	celebPawL: [number, number];
	celebPawR: [number, number];
	celebTail: [number, number];
	jumpEarL: [number, number];
	jumpEarR: [number, number];
	jumpTail: [number, number];
	walkClassPrefix: "dog" | "cat";
}

const CHAR_CONFIGS: Record<MascotCharacter, CharacterConfig> = {
	dog: {
		neckBridgeColor: "#FAF6F2",
		irisColor: "#232225",
		pupilColor: "#141416",
		faceStroke: "#363A40",
		mouthStroke: "#5E3F3B",
		lidColor: "#FAF6F2",
		eyeSize: [35, 40],
		eyeL: [214, 184],
		eyeR: [282, 184],
		browL: [212, 148],
		browR: [285, 148],
		mouth: [248, 246],
		blushL: [188, 222],
		blushR: [308, 222],
		frontNeck: [248, 286],
		frontEarL: [182, 148],
		frontEarR: [318, 150],
		frontTail: [324, 330],
		profTorso: [235, 340],
		profNeck: [308, 272],
		profEarL: [276, 152],
		profEarR: [326, 136],
		profTail: [142, 294],
		profTongue: [375, 254],
		profLegFL: [298, 362],
		profLegFR: [275, 368],
		profLegBL: [148, 358],
		profLegBR: [184, 366],
		celebNeck: [240, 240],
		celebHeadScale: 0.87,
		celebHeadRotDeg: 8,
		celebPawL: [176, 278],
		celebPawR: [272, 290],
		celebTail: [324, 368],
		jumpEarL: [244, 178],
		jumpEarR: [358, 168],
		jumpTail: [148, 316],
		walkClassPrefix: "dog",
	},
	cat: {
		neckBridgeColor: "#F8F8F8",
		irisColor: "#C4CE78",
		pupilColor: "#22272C",
		faceStroke: "#343B42",
		mouthStroke: "#363D44",
		lidColor: "#606870",
		eyeSize: [40, 44],
		eyeL: [224, 204],
		eyeR: [309, 204],
		browL: [226, 166],
		browR: [308, 166],
		mouth: [267, 260],
		blushL: [196, 238],
		blushR: [338, 238],
		frontNeck: [267, 298],
		frontEarL: [216, 152],
		frontEarR: [316, 152],
		frontTail: [184, 405],
		profTorso: [235, 340],
		profNeck: [312, 294],
		profEarL: [302, 160],
		profEarR: [338, 148],
		profTail: [134, 296],
		profLegFL: [274, 362],
		profLegFR: [314, 368],
		profLegBL: [138, 358],
		profLegBR: [184, 368],
		celebNeck: [263, 246],
		celebHeadScale: 0.85,
		celebHeadRotDeg: 0,
		celebPawL: [206, 266],
		celebPawR: [320, 266],
		celebTail: [184, 386],
		jumpEarL: [228, 158],
		jumpEarR: [304, 134],
		jumpTail: [164, 336],
		walkClassPrefix: "cat",
	},
};

const partsCache: Partial<Record<MascotCharacter, MascotPartsMap>> = {};

async function loadCharacterParts(character: MascotCharacter): Promise<MascotPartsMap> {
	const cached = partsCache[character];
	if (cached) return cached;
	if (character === "cat") {
		const mod = await import("./mascot-rig-data-cat");
		partsCache.cat = mod.CAT_MASCOT_PARTS;
		return mod.CAT_MASCOT_PARTS;
	}
	const mod = await import("./mascot-rig-data-dog");
	partsCache.dog = mod.DOG_MASCOT_PARTS;
	return mod.DOG_MASCOT_PARTS;
}

const PartPaths = memo(function PartPaths({ paths }: { paths?: readonly CompactSvgPath[] }) {
	if (!paths || paths.length === 0) return null;
	return (
		<>
			{paths.map((item, idx) => {
				const [d, fill, tx, ty] = item;
				return (
					<path
						key={idx}
						d={d}
						fill={fill}
						transform={tx || ty ? `translate(${tx ?? 0},${ty ?? 0})` : undefined}
					/>
				);
			})}
		</>
	);
});

interface EyeProps {
	cx: number;
	cy: number;
	cfg: CharacterConfig;
	character: MascotCharacter;
	mode: "open" | "surprised" | "happy" | "closed";
	isBlinking: boolean;
}

function ModularEye({ cx, cy, cfg, character, mode, isBlinking }: EyeProps) {
	const [ew, eh] = cfg.eyeSize;
	const rx = ew / 2;
	const ry = eh / 2;
	const irisRx = rx * (character === "dog" ? 0.78 : 0.72);
	const irisRy = ry * (character === "dog" ? 0.80 : 0.76);
	const pupilRx = rx * (character === "dog" ? 0.56 : 0.42);
	const pupilRy = ry * (character === "dog" ? 0.58 : 0.48);

	const showClosedLid = isBlinking && (mode === "open" || mode === "surprised");

	return (
		<g transform={`translate(${cx},${cy})`}>
			{!showClosedLid && mode === "open" && (
				<g>
					<ellipse
						cx={0}
						cy={0}
						rx={rx}
						ry={ry}
						fill="#FFFFFF"
						stroke={cfg.faceStroke}
						strokeWidth={3.6}
					/>
					<ellipse cx={0} cy={1} rx={irisRx} ry={irisRy} fill={cfg.irisColor} />
					<ellipse cx={0} cy={1} rx={pupilRx} ry={pupilRy} fill={cfg.pupilColor} />
					<circle cx={-ew * 0.14} cy={-eh * 0.16} r={ew * 0.12} fill="#FFFFFF" />
					<circle cx={ew * 0.14} cy={eh * 0.16} r={ew * 0.055} fill="#FFFFFF" opacity={0.82} />
				</g>
			)}

			{!showClosedLid && mode === "surprised" && (
				<g>
					<ellipse
						cx={0}
						cy={0}
						rx={rx * 1.12}
						ry={ry * 1.14}
						fill="#FFFFFF"
						stroke={cfg.faceStroke}
						strokeWidth={3.6}
					/>
					<ellipse cx={0} cy={0} rx={irisRx * 0.84} ry={irisRy * 0.84} fill={cfg.irisColor} />
					<ellipse cx={0} cy={0} rx={pupilRx * 0.72} ry={pupilRy * 0.72} fill={cfg.pupilColor} />
					<circle cx={-ew * 0.12} cy={-eh * 0.14} r={ew * 0.11} fill="#FFFFFF" />
				</g>
			)}

			{!showClosedLid && mode === "happy" && (
				<path
					d={`M${-ew * 0.44},3 Q0,${-eh * 0.36} ${ew * 0.44},3`}
					fill="none"
					stroke={cfg.faceStroke}
					strokeWidth={5.2}
					strokeLinecap="round"
				/>
			)}

			{!showClosedLid && mode === "closed" && (
				<path
					d={`M${-ew * 0.44},0 Q0,${eh * 0.28} ${ew * 0.44},0`}
					fill="none"
					stroke={cfg.faceStroke}
					strokeWidth={4.8}
					strokeLinecap="round"
				/>
			)}

			{/* Clean solid-fur eyelid dome + crisp curved lash (ZERO open-eye outline behind!) */}
			{showClosedLid && (
				<g>
					<ellipse cx={0} cy={0} rx={rx * 1.24 + 3} ry={ry * 1.24 + 3} fill={cfg.lidColor} />
					<path
						d={`M${-ew * 0.46},1 Q0,${eh * 0.24} ${ew * 0.46},1`}
						fill="none"
						stroke={cfg.faceStroke}
						strokeWidth={4.6}
						strokeLinecap="round"
					/>
				</g>
			)}
		</g>
	);
}

function ModularFace({
	cfg,
	character,
	expression,
	isBlinking,
	sleeping,
}: {
	cfg: CharacterConfig;
	character: MascotCharacter;
	expression: MascotExpression;
	isBlinking: boolean;
	sleeping?: boolean;
}) {
	const effExpr: MascotExpression = sleeping ? "closed" : expression;

	const eyeLMode: EyeProps["mode"] =
		effExpr === "surprised"
			? "surprised"
			: effExpr === "blush"
				? "happy"
				: effExpr === "closed"
					? "closed"
					: "open";
	const eyeRMode: EyeProps["mode"] =
		effExpr === "wink"
			? "closed"
			: effExpr === "surprised"
				? "surprised"
				: effExpr === "blush"
					? "happy"
					: effExpr === "closed"
						? "closed"
						: "open";

	const browOffsetY =
		effExpr === "surprised"
			? -4.5
			: effExpr === "laugh"
				? -2.5
				: effExpr === "wink" || effExpr === "blush"
					? -1.5
					: effExpr === "closed"
						? 2.0
						: 0;
	const browRotL =
		effExpr === "surprised" ? -9 : effExpr === "wink" ? -5 : effExpr === "closed" ? 5 : 0;
	const browRotR =
		effExpr === "surprised" ? 9 : effExpr === "wink" ? 6 : effExpr === "closed" ? -5 : 0;

	const blushOpacity =
		effExpr === "blush" ? 0.65 : effExpr === "laugh" ? 0.25 : effExpr === "wink" ? 0.16 : 0;

	const [mx, my] = cfg.mouth;

	return (
		<g>
			{/* Rosy Blush_FX */}
			{blushOpacity > 0 && (
				<g opacity={blushOpacity}>
					<ellipse cx={cfg.blushL[0]} cy={cfg.blushL[1]} rx={15} ry={8} fill="#F48C9C" />
					<ellipse cx={cfg.blushR[0]} cy={cfg.blushR[1]} rx={15} ry={8} fill="#F48C9C" />
				</g>
			)}

			{/* Independent Brow_L & Brow_R */}
			<g
				style={{
					transform: `translate(${cfg.browL[0]}px, ${cfg.browL[1] + browOffsetY}px) rotate(${browRotL}deg)`,
					transition: "transform 140ms cubic-bezier(0.42, 0, 0.58, 1)",
				}}
			>
				<path
					d="M-11,2 Q0,-5 11,-1"
					fill="none"
					stroke={cfg.faceStroke}
					strokeWidth={4.8}
					strokeLinecap="round"
				/>
			</g>
			<g
				style={{
					transform: `translate(${cfg.browR[0]}px, ${cfg.browR[1] + browOffsetY}px) rotate(${browRotR}deg)`,
					transition: "transform 140ms cubic-bezier(0.42, 0, 0.58, 1)",
				}}
			>
				<path
					d="M-11,-1 Q0,-5 11,2"
					fill="none"
					stroke={cfg.faceStroke}
					strokeWidth={4.8}
					strokeLinecap="round"
				/>
			</g>

			{/* Independent Eye_L & Eye_R with organic Eyelid blink */}
			<ModularEye
				cx={cfg.eyeL[0]}
				cy={cfg.eyeL[1]}
				cfg={cfg}
				character={character}
				mode={eyeLMode}
				isBlinking={isBlinking}
			/>
			<ModularEye
				cx={cfg.eyeR[0]}
				cy={cfg.eyeR[1]}
				cfg={cfg}
				character={character}
				mode={eyeRMode}
				isBlinking={isBlinking}
			/>

			{/* Modular Mouth_Group (strict single-mouth rendering — zero overlap!) */}
			<g transform={`translate(${mx},${my})`}>
				{effExpr === "happy" && (
					<g>
						<ellipse
							cx={0}
							cy={5}
							rx={17}
							ry={12}
							fill="#7C2E3C"
							stroke={cfg.mouthStroke}
							strokeWidth={3}
						/>
						<g className="om-rig-tongue" style={{ transformOrigin: "0px 1px" }}>
							<ellipse
								cx={0}
								cy={10}
								rx={11}
								ry={12}
								fill="#F27C90"
								stroke="#D45D72"
								strokeWidth={2.4}
							/>
						</g>
						<path
							d="M-22,-6 Q-11,6 0,-4 Q11,6 22,-6"
							fill="none"
							stroke={cfg.mouthStroke}
							strokeWidth={3.8}
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</g>
				)}

				{effExpr === "laugh" && (
					<g>
						<ellipse
							cx={0}
							cy={8}
							rx={20}
							ry={15}
							fill="#7C2E3C"
							stroke={cfg.mouthStroke}
							strokeWidth={3.2}
						/>
						<ellipse cx={0} cy={13} rx={12} ry={8} fill="#F27C90" />
						<polygon points="-14,-4 -8,-4 -11,3" fill="#FFFFFF" />
						<polygon points="8,-4 14,-4 11,3" fill="#FFFFFF" />
						<path
							d="M-22,-6 Q-11,6 0,-4 Q11,6 22,-6"
							fill="none"
							stroke={cfg.mouthStroke}
							strokeWidth={3.8}
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</g>
				)}

				{effExpr === "wink" && (
					<path
						d="M-19,-3 Q2,10 21,-8"
						fill="none"
						stroke={cfg.mouthStroke}
						strokeWidth={4}
						strokeLinecap="round"
					/>
				)}

				{effExpr === "closed" && (
					<path
						d="M-19,-5 Q-9,5 0,-3 Q9,5 19,-5"
						fill="none"
						stroke={cfg.mouthStroke}
						strokeWidth={3.8}
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				)}

				{effExpr === "surprised" && (
					<ellipse
						cx={0}
						cy={5}
						rx={10}
						ry={12}
						fill="#7C2E3C"
						stroke={cfg.mouthStroke}
						strokeWidth={3.4}
					/>
				)}

				{effExpr === "blush" && (
					<path
						d="M-23,-7 Q-11,7 0,-3 Q11,7 23,-7"
						fill="none"
						stroke={cfg.mouthStroke}
						strokeWidth={4}
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				)}
			</g>
		</g>
	);
}

/** 6-angle 360° spin steps (45 frames @ 60 FPS = 750ms total): Front -> 3/4 R -> Profile R -> Back -> Profile L -> 3/4 L -> Front */
const SPIN_STEPS: readonly {
	key: "spin_front" | "spin_three_quarter" | "spin_profile" | "spin_back";
	flip: 1 | -1;
	ms: number;
}[] = [
	{ key: "spin_front", flip: 1, ms: 95 },
	{ key: "spin_three_quarter", flip: 1, ms: 100 },
	{ key: "spin_profile", flip: 1, ms: 105 },
	{ key: "spin_back", flip: 1, ms: 115 },
	{ key: "spin_profile", flip: -1, ms: 105 },
	{ key: "spin_three_quarter", flip: -1, ms: 110 },
	{ key: "spin_front", flip: 1, ms: 120 },
];

type JumpPhase = "crouch_in" | "air" | "crouch_land" | "settle";

export function MascotSvgRig({
	character,
	state,
	expression,
	hovered = false,
	facing = "right",
	className = "h-36 w-36",
}: MascotSvgRigProps) {
	const [parts, setParts] = useState<MascotPartsMap | null>(() => partsCache[character] ?? null);
	const [isBlinking, setIsBlinking] = useState(false);
	const [spinIdx, setSpinIdx] = useState(0);
	const [jumpPhase, setJumpPhase] = useState<JumpPhase>("crouch_in");

	const cfg = CHAR_CONFIGS[character];

	// Lazy-load optimized SVG part geometry for the active character
	useEffect(() => {
		let cancelled = false;
		const cached = partsCache[character];
		if (cached) {
			setParts(cached);
			return;
		}
		void loadCharacterParts(character).then((loaded) => {
			if (!cancelled) setParts(loaded);
		});
		return () => {
			cancelled = true;
		};
	}, [character]);

	// Organic asymmetric blink every 2.5s–4.5s (disabled automatically on wink, closed, blush, or sleep!)
	useEffect(() => {
		const blinkAllowed =
			state === "idle" &&
			expression !== "wink" &&
			expression !== "closed" &&
			expression !== "blush";
		if (!blinkAllowed) {
			setIsBlinking(false);
			return;
		}

		let waitTimer: number | null = null;
		let openTimer: number | null = null;
		let cancelled = false;
		let step = 0;
		const intervals = [2500, 4100, 3100, 4400, 2700];

		const scheduleBlink = () => {
			if (cancelled) return;
			const delay = intervals[step % intervals.length];
			step++;
			waitTimer = window.setTimeout(() => {
				if (cancelled) return;
				setIsBlinking(true);
				openTimer = window.setTimeout(() => {
					if (cancelled) return;
					setIsBlinking(false);
					scheduleBlink();
				}, 125);
			}, delay);
		};

		scheduleBlink();
		return () => {
			cancelled = true;
			if (waitTimer) window.clearTimeout(waitTimer);
			if (openTimer) window.clearTimeout(openTimer);
		};
	}, [state, expression]);

	// 6-angle 360° Spin sequencer (~750ms full rotation)
	useEffect(() => {
		if (state !== "spin") {
			setSpinIdx(0);
			return;
		}
		let cancelled = false;
		let idx = 0;
		let timer: number | null = null;
		setSpinIdx(0);

		const advance = () => {
			if (cancelled) return;
			timer = window.setTimeout(() => {
				if (cancelled) return;
				idx = (idx + 1) % SPIN_STEPS.length;
				setSpinIdx(idx);
				advance();
			}, SPIN_STEPS[idx].ms);
		};
		advance();
		return () => {
			cancelled = true;
			if (timer) window.clearTimeout(timer);
		};
	}, [state]);

	// 4-phase Jump sequencer (1000ms loop: crouch_in 165ms -> air 565ms -> crouch_land 135ms -> settle 135ms)
	useEffect(() => {
		if (state !== "jump") {
			setJumpPhase("crouch_in");
			return;
		}
		let cancelled = false;
		const timers: number[] = [];

		const runCycle = () => {
			if (cancelled) return;
			setJumpPhase("crouch_in");
			timers.push(window.setTimeout(() => !cancelled && setJumpPhase("air"), 165));
			timers.push(window.setTimeout(() => !cancelled && setJumpPhase("crouch_land"), 730));
			timers.push(window.setTimeout(() => !cancelled && setJumpPhase("settle"), 865));
			timers.push(window.setTimeout(() => !cancelled && runCycle(), 1000));
		};
		runCycle();

		return () => {
			cancelled = true;
			for (const t of timers) window.clearTimeout(t);
		};
	}, [state]);

	// Lightweight PNG fallback during the ~5ms dynamic chunk resolution
	if (!parts) {
		return (
			<img
				src={`/mascots/${character}.png`}
				alt={character === "cat" ? "Mascote Gatinho OverMail" : "Mascote Cachorrinha OverMail"}
				className={`${className} object-contain select-none`}
				draggable={false}
			/>
		);
	}

	const pfx = cfg.walkClassPrefix;
	const spinStep = SPIN_STEPS[spinIdx] ?? SPIN_STEPS[0];
	const showSpinFx = state === "spin" && spinIdx >= 1 && spinIdx <= 5;
	const shadowClass =
		state === "jump"
			? "om-rig-shadow-jump"
			: state === "celebrate"
				? "om-rig-shadow-celebrate"
				: state === "walk"
					? "om-rig-shadow-walk"
					: state === "spin"
						? "om-rig-shadow-spin"
						: "";

	return (
		<svg
			viewBox="0 0 500 500"
			className={`${className} block overflow-visible select-none`}
			role="img"
			aria-label={character === "cat" ? "Mascote Gatinho OverMail" : "Mascote Cachorrinha OverMail"}
		>
			{/* Dynamic Ground_Shadow */}
			<ellipse
				cx={250}
				cy={462}
				rx={116}
				ry={12}
				fill="#000000"
				opacity={0.18}
				className={shadowClass}
				style={{ transformOrigin: "250px 462px" }}
			/>

			{/* ======================================================== */}
			{/* STATE: IDLE or SLEEP (Articulated Front Puppet)          */}
			{/* ======================================================== */}
			{(state === "idle" || state === "sleep") && (
				<g
					className={state === "sleep" ? "om-rig-sleep-torso" : "om-rig-idle-torso"}
					style={{ transformOrigin: "250px 460px" }}
				>
					{/* Front Tail behind torso */}
					<g
						className={state === "sleep" ? "om-rig-sleep-tail" : "om-rig-idle-tail"}
						style={{ transformOrigin: `${cfg.frontTail[0]}px ${cfg.frontTail[1]}px` }}
					>
						<PartPaths paths={parts.front_tail} />
					</g>

					{/* Front Torso */}
					<PartPaths paths={parts.front_torso} />

					{/* Seamless Neck Bridge behind Collar_Layer */}
					<ellipse
						cx={cfg.frontNeck[0]}
						cy={cfg.frontNeck[1]}
						rx={46}
						ry={22}
						fill={cfg.neckBridgeColor}
					/>

					{/* Dedicated Collar_Layer */}
					<PartPaths paths={parts.front_collar} />

					{/* Front_Neck_Bone pivoted EXACTLY at collar center */}
					<g
						style={{
							transformOrigin: `${cfg.frontNeck[0]}px ${cfg.frontNeck[1]}px`,
							transform:
								state === "idle" && hovered ? "rotate(5deg) translateY(-1px)" : undefined,
							transition: "transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1)",
						}}
					>
						<g
							className={state === "sleep" ? "om-rig-sleep-head" : "om-rig-idle-head"}
							style={{ transformOrigin: `${cfg.frontNeck[0]}px ${cfg.frontNeck[1]}px` }}
						>
							{/* Articulated Front Ears behind head_base */}
							<g
								className={state === "sleep" ? "om-rig-sleep-ear-l" : "om-rig-idle-ear-l"}
								style={{ transformOrigin: `${cfg.frontEarL[0]}px ${cfg.frontEarL[1]}px` }}
							>
								<PartPaths paths={parts.front_ear_l} />
							</g>
							<g
								className={state === "sleep" ? "om-rig-sleep-ear-r" : "om-rig-idle-ear-r"}
								style={{ transformOrigin: `${cfg.frontEarR[0]}px ${cfg.frontEarR[1]}px` }}
							>
								<PartPaths paths={parts.front_ear_r} />
							</g>

							{/* Clean Blank Head Base (zero dots, zero straight ear seam) */}
							<PartPaths paths={parts.front_head_base} />

							{/* Independent Modular Facial Rig */}
							<ModularFace
								cfg={cfg}
								character={character}
								expression={expression}
								isBlinking={isBlinking}
								sleeping={state === "sleep"}
							/>
						</g>
					</g>

					{/* Floating Zzz when sleeping */}
					{state === "sleep" && (
						<g fill="#94A3B8" fontWeight="800" fontFamily="system-ui, sans-serif">
							<text x={346} y={170} fontSize={26} className="om-rig-zzz-1">
								z
							</text>
							<text x={372} y={136} fontSize={32} className="om-rig-zzz-2">
								Z
							</text>
							<text x={402} y={100} fontSize={24} className="om-rig-zzz-3">
								z
							</text>
						</g>
					)}
				</g>
			)}

			{/* ======================================================== */}
			{/* STATE: WALK (Articulated Quadruped 0.60s Diagonal Trot)  */}
			{/* ======================================================== */}
			{state === "walk" && (
				<g
					style={{
						transformOrigin: "250px 460px",
						transform: facing === "left" ? "scaleX(-1)" : undefined,
					}}
				>
					<g
						className="om-rig-walk-torso"
						style={{ transformOrigin: `${cfg.profTorso[0]}px ${cfg.profTorso[1]}px` }}
					>
						{/* Far Legs (BEHIND torso for 2.5D depth) */}
						<g
							className={`om-rig-${pfx}-leg-br`}
							style={{ transformOrigin: `${cfg.profLegBR[0]}px ${cfg.profLegBR[1]}px` }}
						>
							<PartPaths paths={parts.prof_leg_br} />
						</g>
						<g
							className={`om-rig-${pfx}-leg-fr`}
							style={{ transformOrigin: `${cfg.profLegFR[0]}px ${cfg.profLegFR[1]}px` }}
						>
							<PartPaths paths={parts.prof_leg_fr} />
						</g>

						{/* Tail with 3-frame follow-through */}
						<g
							className="om-rig-walk-tail"
							style={{ transformOrigin: `${cfg.profTail[0]}px ${cfg.profTail[1]}px` }}
						>
							<PartPaths paths={parts.prof_tail} />
						</g>

						{/* Clean Trunk Torso */}
						<PartPaths paths={parts.prof_torso} />

						{/* Near Legs (ON TOP of torso) */}
						<g
							className={`om-rig-${pfx}-leg-bl`}
							style={{ transformOrigin: `${cfg.profLegBL[0]}px ${cfg.profLegBL[1]}px` }}
						>
							<PartPaths paths={parts.prof_leg_bl} />
						</g>
						<g
							className={`om-rig-${pfx}-leg-fl`}
							style={{ transformOrigin: `${cfg.profLegFL[0]}px ${cfg.profLegFL[1]}px` }}
						>
							<PartPaths paths={parts.prof_leg_fl} />
						</g>

						{/* Neck_Bone -> Head + Far Ear + Profile Tongue + Near Ear */}
						<g
							className="om-rig-walk-head"
							style={{ transformOrigin: `${cfg.profNeck[0]}px ${cfg.profNeck[1]}px` }}
						>
							<g
								className="om-rig-walk-ear-r"
								style={{ transformOrigin: `${cfg.profEarR[0]}px ${cfg.profEarR[1]}px` }}
							>
								<PartPaths paths={parts.prof_ear_r} />
							</g>

							<PartPaths paths={parts.prof_head} />

							{cfg.profTongue && parts.prof_tongue && (
								<g
									className="om-rig-walk-tongue"
									style={{ transformOrigin: `${cfg.profTongue[0]}px ${cfg.profTongue[1]}px` }}
								>
									<PartPaths paths={parts.prof_tongue} />
								</g>
							)}

							<g
								className="om-rig-walk-ear-l"
								style={{ transformOrigin: `${cfg.profEarL[0]}px ${cfg.profEarL[1]}px` }}
							>
								<PartPaths paths={parts.prof_ear_l} />
							</g>
						</g>

						{/* Collar cleanly over neck-to-torso seam */}
						<PartPaths paths={parts.prof_collar} />
					</g>
				</g>
			)}

			{/* ======================================================== */}
			{/* STATE: JUMP (4 Real Phases + Gravity Ears/Tail + Dust)   */}
			{/* ======================================================== */}
			{state === "jump" && (
				<g>
					{/* Dust_FX puffs on launch & landing */}
					<g className="om-rig-dust-l" style={{ transformOrigin: "210px 456px" }}>
						<ellipse cx={200} cy={456} rx={18} ry={10} fill="#F2EEE8" />
						<ellipse cx={180} cy={448} rx={11} ry={8} fill="#FFFFFF" />
					</g>
					<g className="om-rig-dust-r" style={{ transformOrigin: "290px 456px" }}>
						<ellipse cx={300} cy={456} rx={18} ry={10} fill="#F2EEE8" />
						<ellipse cx={320} cy={448} rx={11} ry={8} fill="#FFFFFF" />
					</g>

					<g className="om-rig-jump-root" style={{ transformOrigin: "250px 460px" }}>
						{(jumpPhase === "crouch_in" || jumpPhase === "crouch_land") && (
							<PartPaths paths={parts.pose_crouch} />
						)}

						{jumpPhase === "air" && (
							<g>
								<g
									className="om-rig-jump-tail"
									style={{ transformOrigin: `${cfg.jumpTail[0]}px ${cfg.jumpTail[1]}px` }}
								>
									<PartPaths paths={parts.jump_tail} />
								</g>
								<PartPaths paths={parts.jump_body} />
								<g
									className="om-rig-jump-ear-l"
									style={{ transformOrigin: `${cfg.jumpEarL[0]}px ${cfg.jumpEarL[1]}px` }}
								>
									<PartPaths paths={parts.jump_ear_l} />
								</g>
								<g
									className="om-rig-jump-ear-r"
									style={{ transformOrigin: `${cfg.jumpEarR[0]}px ${cfg.jumpEarR[1]}px` }}
								>
									<PartPaths paths={parts.jump_ear_r} />
								</g>
							</g>
						)}

						{jumpPhase === "settle" && <PartPaths paths={parts.spin_front} />}
					</g>
				</g>
			)}

			{/* ======================================================== */}
			{/* STATE: SPIN (6 Real Angles in ~0.75s + Kinetic FX Lines) */}
			{/* ======================================================== */}
			{state === "spin" && (
				<g>
					<g className="om-rig-spin-hop" style={{ transformOrigin: "250px 460px" }}>
						<g
							style={{
								transformOrigin: "250px 460px",
								transform: `scaleX(${spinStep.flip})`,
							}}
						>
							<g className="om-rig-spin-compress" style={{ transformOrigin: "250px 460px" }}>
								<PartPaths paths={parts[spinStep.key]} />
							</g>
						</g>
					</g>

					{/* 2 sleek curved kinetic swoop lines */}
					{showSpinFx && (
						<g className="om-rig-spin-fx" style={{ transformOrigin: "250px 310px" }}>
							<path
								d="M85,292 Q250,255 415,294"
								fill="none"
								stroke="#FFFFFF"
								strokeOpacity={0.68}
								strokeWidth={4}
								strokeLinecap="round"
							/>
							<path
								d="M105,340 Q250,374 395,338"
								fill="none"
								stroke="#DCE6F2"
								strokeOpacity={0.55}
								strokeWidth={3.4}
								strokeLinecap="round"
							/>
						</g>
					)}
				</g>
			)}

			{/* ======================================================== */}
			{/* STATE: CELEBRATE (Double Hop + Waving Paws + Fast Tail)  */}
			{/* ======================================================== */}
			{state === "celebrate" && (
				<g className="om-rig-celeb-root" style={{ transformOrigin: "250px 460px" }}>
					{/* Fast-wagging tail */}
					<g
						className="om-rig-celeb-tail"
						style={{ transformOrigin: `${cfg.celebTail[0]}px ${cfg.celebTail[1]}px` }}
					>
						<PartPaths paths={parts.celeb_tail} />
					</g>

					{/* Standing torso (strictly below collar) */}
					<PartPaths paths={parts.celeb_torso} />

					{/* Neck bridge + dedicated Collar */}
					<ellipse
						cx={cfg.celebNeck[0]}
						cy={cfg.celebNeck[1] + 4}
						rx={40}
						ry={18}
						fill={cfg.neckBridgeColor}
					/>
					<PartPaths paths={parts.celeb_collar} />

					{/* Laughing articulated head + bouncing ears */}
					<g
						transform={`translate(${cfg.celebNeck[0]},${cfg.celebNeck[1]}) rotate(${cfg.celebHeadRotDeg}) scale(${cfg.celebHeadScale})`}
					>
						<g className="om-rig-celeb-head" style={{ transformOrigin: "0px 0px" }}>
							<g transform={`translate(${-cfg.frontNeck[0]},${-cfg.frontNeck[1]})`}>
								<g
									className="om-rig-celeb-ear-l"
									style={{ transformOrigin: `${cfg.frontEarL[0]}px ${cfg.frontEarL[1]}px` }}
								>
									<PartPaths paths={parts.front_ear_l} />
								</g>
								<g
									className="om-rig-celeb-ear-r"
									style={{ transformOrigin: `${cfg.frontEarR[0]}px ${cfg.frontEarR[1]}px` }}
								>
									<PartPaths paths={parts.front_ear_r} />
								</g>
								<PartPaths paths={parts.front_head_base} />
								<ModularFace
									cfg={cfg}
									character={character}
									expression={expression === "blush" ? "blush" : "laugh"}
									isBlinking={false}
								/>
							</g>
						</g>
					</g>

					{/* Waving front paws (±12°) */}
					<g
						className="om-rig-celeb-paw-l"
						style={{ transformOrigin: `${cfg.celebPawL[0]}px ${cfg.celebPawL[1]}px` }}
					>
						<PartPaths paths={parts.celeb_paw_l} />
					</g>
					<g
						className="om-rig-celeb-paw-r"
						style={{ transformOrigin: `${cfg.celebPawR[0]}px ${cfg.celebPawR[1]}px` }}
					>
						<PartPaths paths={parts.celeb_paw_r} />
					</g>
				</g>
			)}
		</svg>
	);
}
