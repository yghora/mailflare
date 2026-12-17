"use client";

export interface MalteseMascotSvgProps {
	className?: string;
	barking?: boolean;
	showEnvelope?: boolean;
}

/**
 * Duolingo-inspired flat geometric vector Maltese puppy mascot for OverMail.
 * Animated with squash-and-stretch body bounce, floppy ears, wagging tail,
 * blinking eyes, barking mouth, comic bark waves, and floating red envelope.
 */
export function MalteseMascotSvg({
	className = "h-28 w-28",
	barking = true,
	showEnvelope = true,
}: MalteseMascotSvgProps) {
	return (
		<svg
			viewBox="0 0 180 170"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
			className={className}
			aria-hidden="true"
		>
			{/* Ground shadow synced with jump */}
			<ellipse
				cx="82"
				cy="154"
				rx="44"
				ry="8"
				fill="#1E293B"
				fillOpacity="0.16"
				className={barking ? "overmail-shadow-pulse" : ""}
			/>

			{/* Main animated puppy group (squash & stretch bounce) */}
			<g className={barking ? "overmail-dog-bounce" : ""}>
				{/* Fluffy wagging tail */}
				<g className="overmail-tail-wag">
					<path
						d="M44 114 C26 112, 20 94, 28 84 C34 77, 44 82, 43 92 C48 91, 52 98, 49 108 Z"
						fill="#FFFFFF"
						stroke="#2B3544"
						strokeWidth="3.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M32 95 C30 89, 34 85, 37 87"
						stroke="#D7E1EC"
						strokeWidth="2.5"
						strokeLinecap="round"
					/>
				</g>

				{/* Back legs */}
				<path
					d="M52 130 C48 142, 46 149, 55 150 C63 151, 66 143, 66 134 Z"
					fill="#F1F5F9"
					stroke="#2B3544"
					strokeWidth="3.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>

				{/* Fluffy torso */}
				<path
					d="M46 108 C42 126, 52 139, 78 139 C104 139, 114 126, 110 107 C106 94, 94 88, 78 88 C61 88, 49 95, 46 108 Z"
					fill="#FFFFFF"
					stroke="#2B3544"
					strokeWidth="3.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
				{/* Soft belly shading (Duolingo flat-shadow style) */}
				<path
					d="M54 125 C64 134, 92 134, 102 124 C95 135, 63 136, 54 125 Z"
					fill="#E2E8F0"
				/>

				{/* Playful raised front paws */}
				<path
					d="M72 126 C70 139, 74 148, 84 147 C92 146, 93 137, 90 128"
					fill="#FFFFFF"
					stroke="#2B3544"
					strokeWidth="3.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
				<path
					d="M99 116 C108 122, 116 128, 112 135 C107 141, 98 137, 94 129"
					fill="#FFFFFF"
					stroke="#2B3544"
					strokeWidth="3.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>

				{/* OverMail Red Collar (#E51923) */}
				<path
					d="M58 93 C70 102, 92 102, 104 93 C106 98, 105 104, 100 107 C87 114, 73 114, 61 107 C57 104, 56 98, 58 93 Z"
					fill="#E51923"
					stroke="#2B3544"
					strokeWidth="3.2"
					strokeLinejoin="round"
				/>
				{/* Collar highlight */}
				<path
					d="M65 99 C74 104, 88 104, 97 99"
					stroke="#FF6B73"
					strokeWidth="2.2"
					strokeLinecap="round"
				/>
				{/* Tiny envelope charm on collar */}
				<g transform="translate(81, 106) rotate(-6)">
					<rect
						x="0"
						y="0"
						width="16"
						height="12"
						rx="3"
						fill="#FFFFFF"
						stroke="#2B3544"
						strokeWidth="2.4"
					/>
					<path
						d="M1.5 2 L8 7.5 L14.5 2"
						stroke="#E51923"
						strokeWidth="2.2"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</g>

				{/* Left floppy Maltese ear */}
				<g className={barking ? "overmail-ear-left" : ""}>
					<path
						d="M52 46 C34 45, 25 60, 28 74 C30 83, 41 85, 48 77 C52 72, 54 60, 54 51 Z"
						fill="#FFFFFF"
						stroke="#2B3544"
						strokeWidth="3.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M35 72 C34 65, 38 58, 44 55"
						stroke="#E2E8F0"
						strokeWidth="3"
						strokeLinecap="round"
					/>
				</g>

				{/* Right floppy Maltese ear */}
				<g className={barking ? "overmail-ear-right" : ""}>
					<path
						d="M111 45 C127 44, 136 58, 133 72 C131 81, 121 83, 114 75 C110 70, 108 58, 109 50 Z"
						fill="#FFFFFF"
						stroke="#2B3544"
						strokeWidth="3.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
					<path
						d="M126 70 C127 63, 123 56, 117 53"
						stroke="#E2E8F0"
						strokeWidth="3"
						strokeLinecap="round"
					/>
				</g>

				{/* Fluffy Maltese Head */}
				<path
					d="M50 64 C47 45, 60 32, 76 31 C80 25, 89 26, 91 32 C107 34, 117 47, 114 64 C118 71, 115 82, 106 87 C98 95, 65 95, 57 87 C48 82, 46 71, 50 64 Z"
					fill="#FFFFFF"
					stroke="#2B3544"
					strokeWidth="3.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
				{/* Soft cheek fluff highlights */}
				<ellipse cx="62" cy="76" rx="6" ry="3.5" fill="#FFE4E6" />
				<ellipse cx="105" cy="76" rx="6" ry="3.5" fill="#FFE4E6" />

				{/* Expressive Duolingo eyebrows */}
				<path
					d="M65 48 C68 44, 74 44, 77 47"
					stroke="#2B3544"
					strokeWidth="3.2"
					strokeLinecap="round"
				/>
				<path
					d="M93 47 C96 44, 102 44, 105 48"
					stroke="#2B3544"
					strokeWidth="3.2"
					strokeLinecap="round"
				/>

				{/* Big glossy eyes with blink */}
				<g className="overmail-eye-blink">
					{/* Left eye */}
					<circle cx="72" cy="60" r="7.5" fill="#2B3544" />
					<circle cx="74.5" cy="57.5" r="2.7" fill="#FFFFFF" />
					<circle cx="69.5" cy="63" r="1.2" fill="#FFFFFF" />
					{/* Right eye */}
					<circle cx="99" cy="60" r="7.5" fill="#2B3544" />
					<circle cx="101.5" cy="57.5" r="2.7" fill="#FFFFFF" />
					<circle cx="96.5" cy="63" r="1.2" fill="#FFFFFF" />
				</g>

				{/* Cute button nose */}
				<ellipse cx="87" cy="68.5" rx="5.5" ry="4" fill="#2B3544" />
				<ellipse cx="85.5" cy="67.2" rx="1.8" ry="1" fill="#64748B" />

				{/* Animated barking mouth + happy pink tongue */}
				<g className={barking ? "overmail-mouth-bark" : ""}>
					<path
						d="M78 75 C81 79, 85 78, 87 74 C89 78, 94 79, 97 75 C97 84, 92 89, 87 89 C81 89, 77 84, 78 75 Z"
						fill="#2B3544"
						stroke="#2B3544"
						strokeWidth="2.2"
						strokeLinejoin="round"
					/>
					<path
						d="M82 82 C84 80, 90 80, 92 82 C92 87, 89 90, 87 90 C84 90, 82 87, 82 82 Z"
						fill="#FF758F"
					/>
				</g>
			</g>

			{/* Comic bark waves ("Au! Au!") */}
			{barking && (
				<g className="overmail-bark-wave">
					<path
						d="M126 54 L139 46"
						stroke="#E51923"
						strokeWidth="4"
						strokeLinecap="round"
					/>
					<path
						d="M129 66 L146 66"
						stroke="#2B3544"
						strokeWidth="4"
						strokeLinecap="round"
					/>
					<path
						d="M126 78 L139 86"
						stroke="#E51923"
						strokeWidth="4"
						strokeLinecap="round"
					/>
				</g>
			)}

			{/* Floating OverMail Red Envelope */}
			{showEnvelope && (
				<g className={barking ? "overmail-envelope-float" : ""}>
					<g transform="translate(132, 92) rotate(10)">
						<rect
							x="0"
							y="0"
							width="34"
							height="24"
							rx="5"
							fill="#FFFFFF"
							stroke="#2B3544"
							strokeWidth="3"
						/>
						<path
							d="M2 3 L17 14 L32 3 Z"
							fill="#E51923"
							stroke="#2B3544"
							strokeWidth="2.6"
							strokeLinejoin="round"
						/>
						<path
							d="M2 21 L12 12 M32 21 L22 12"
							stroke="#CBD5E1"
							strokeWidth="2"
							strokeLinecap="round"
						/>
					</g>
				</g>
			)}
		</svg>
	);
}
