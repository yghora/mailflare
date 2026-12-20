"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	browserSupportsWebAuthn,
	browserSupportsWebAuthnAutofill,
	startAuthentication,
	WebAuthnAbortService,
} from "@simplewebauthn/browser";
import { KeyRound, Mail, ShieldCheck } from "@/components/icons";
import { useBranding } from "@/components/branding-provider";
import { useLanguage } from "@/components/language-provider";
import { AppSlot } from "@/plugins/app-pages";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	FallenDotsOverlay,
	FallingPasswordField,
	isTouchScreen,
	SlotSubmitButton,
	useFallingDotsPhysics,
	type LoginPhase,
} from "@/components/auth/falling-password-field";
import { dispatchLoginMorph } from "@/components/auth/login-morph-host";
import { TurnstileField } from "@/components/auth/turnstile";
import { authErrorText } from "@/lib/auth/error-messages";
import { isPasskeyCancellation } from "@/lib/auth/webauthn/browser-errors";
import {
	finishPasskeyLogin,
	requestPasskeyLoginOptions,
	submitLogin,
	submitMfaCode,
	submitPasskeyLogin,
	submitPasskeyMfa,
} from "./utils";

function CleanField({
	id,
	name,
	type = "text",
	label,
	value,
	onChange,
	placeholder,
	autoComplete,
	autoFocus,
	inputMode,
	autoCapitalize,
	autoCorrect,
	spellCheck,
	required,
	disabled,
	hasError,
	errorId,
}: {
	id: string;
	name: string;
	type?: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	autoComplete?: string;
	autoFocus?: boolean;
	inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
	autoCapitalize?: string;
	autoCorrect?: string;
	spellCheck?: boolean;
	required?: boolean;
	disabled?: boolean;
	hasError?: boolean;
	errorId?: string;
}) {
	return (
		<div>
			<label
				htmlFor={id}
				className={`mb-1.5 block text-[13px] font-medium transition-colors duration-150 ${
					hasError
						? "text-[#E51923] dark:text-[#ff7b82]"
						: "text-[#444746] dark:text-[#c4c7c5]"
				}`}
			>
				{label}
			</label>
			<input
				id={id}
				name={name}
				type={type}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				placeholder={placeholder}
				autoComplete={autoComplete}
				autoFocus={autoFocus}
				inputMode={inputMode}
				autoCapitalize={autoCapitalize}
				autoCorrect={autoCorrect}
				spellCheck={spellCheck}
				required={required}
				disabled={disabled}
				aria-invalid={hasError ? true : undefined}
				aria-describedby={hasError ? errorId : undefined}
				className={`h-[52px] w-full rounded-[10px] border bg-black/[0.02] px-4 text-base text-[#1f1f1f] outline-none transition-colors placeholder:text-[#8e918f]/60 disabled:opacity-60 dark:bg-[#ffffff]/[0.035] dark:text-[#f3f4f6] ${
					hasError
						? "border-[#E51923] focus:border-[#E51923]"
						: "border-black/[0.14] hover:border-black/[0.24] focus:border-[#E51923]/80 dark:border-[#ffffff]/[0.14] dark:hover:border-[#ffffff]/[0.24] dark:focus:border-[#ffffff]/[0.32]"
				}`}
			/>
		</div>
	);
}

export function LoginClient({ adding = false }: { adding?: boolean }) {
	const { t, locale } = useLanguage();
	const branding = useBranding();
	const router = useRouter();

	const cardRef = useRef<HTMLElement | null>(null);
	const passwordBoxRef = useRef<HTMLDivElement | null>(null);
	const passwordInputRef = useRef<HTMLInputElement | null>(null);
	const successOrbRef = useRef<HTMLSpanElement | null>(null);
	const submitBtnRef = useRef<HTMLButtonElement | null>(null);
	const secondaryBtnRef = useRef<HTMLButtonElement | null>(null);

	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [phase, setPhase] = useState<LoginPhase>("idle");
	const [exiting, setExiting] = useState(false);
	const [morphing, setMorphing] = useState(false);
	const [shakeKey, setShakeKey] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [turnstileReset, setTurnstileReset] = useState(0);

	// Set once the password is accepted for an account with a second factor.
	const [challengeToken, setChallengeToken] = useState<string | null>(null);
	const [methods, setMethods] = useState<string[]>([]);
	const [code, setCode] = useState("");
	const [trustDevice, setTrustDevice] = useState(false);
	const runningRef = useRef(false);

	// Set while another kind of account is being added: its app shows its own sign-in instead of this form.
	const [externalAccount, setExternalAccount] = useState(false);

	const { dots, dropDots, consumeOneDot, clearAllDots } = useFallingDotsPhysics({
		cardRef,
		passwordBoxRef,
		submitBtnRef,
		secondaryBtnRef,
	});

	const finish = useCallback(
		(redirect?: string) => {
			router.replace(redirect ?? "/");
			router.refresh();
		},
		[router],
	);

	const launchSuccessMorph = useCallback(
		(redirect?: string, holdMs = 1180) => {
			window.setTimeout(() => {
				const orbRect = successOrbRef.current?.getBoundingClientRect();
				const cardRect = cardRef.current?.getBoundingClientRect();
				const x = orbRect
					? orbRect.left + orbRect.width / 2
					: cardRect
						? cardRect.left + cardRect.width / 2
						: window.innerWidth / 2;
				const y = orbRect
					? orbRect.top + orbRect.height / 2
					: cardRect
						? cardRect.top + cardRect.height / 2
						: window.innerHeight / 2;
				const size = orbRect ? orbRect.width : 28;
				setMorphing(true);
				setExiting(true);
				dispatchLoginMorph({ x, y, size, iconUrl: branding.iconUrl });
			}, holdMs);
			// Navigate in the background while the orb is lifting & spinning into the Overmail logo.
			window.setTimeout(() => finish(redirect), holdMs + 160);
		},
		[branding.iconUrl, finish],
	);

	// Offer saved passkeys through the browser's credential picker (conditional mediation).
	useEffect(() => {
		let cancelled = false;
		if (!browserSupportsWebAuthn()) return;
		void (async () => {
			let succeeded = false;
			try {
				if (!(await browserSupportsWebAuthnAutofill())) return;
				const options = await requestPasskeyLoginOptions();
				if (cancelled || !options.options || !options.ceremonyToken) return;
				const response = await startAuthentication({
					optionsJSON: options.options as Parameters<typeof startAuthentication>[0]["optionsJSON"],
					useBrowserAutofill: true,
				});
				if (cancelled || runningRef.current) return;
				runningRef.current = true;
				setPhase("checking");
				const { ok, data } = await finishPasskeyLogin(options, response);
				if (ok) {
					succeeded = true;
					clearAllDots();
					setPhase("right");
					launchSuccessMorph(data.redirect, 760);
				}
			} catch {
				// Ignore cancelled or unavailable autofill prompts on load.
			} finally {
				if (!cancelled && !succeeded) setPhase("idle");
			}
		})();
		return () => {
			cancelled = true;
			WebAuthnAbortService.cancelCeremony();
		};
	}, [finish]);

	async function onPasskey() {
		if (!browserSupportsWebAuthn()) {
			setError(t("passkey.browserUnsupported"));
			return;
		}
		setPhase("checking");
		setError(null);
		try {
			const { ok, data } = await submitPasskeyLogin();
			if (!ok) {
				setError(authErrorText(data.code, t, "passkey.loginFailed"));
				setPhase("idle");
				return;
			}
			clearAllDots();
			setPhase("right");
			launchSuccessMorph(data.redirect, 760);
		} catch (err) {
			setError(isPasskeyCancellation(err) ? t("authError.passkeyCancelled") : t("authError.passkeyUnavailable"));
			setPhase("idle");
		}
	}

	async function onPasskeyMfa() {
		if (!challengeToken) return;
		setPhase("checking");
		setError(null);
		try {
			const { ok, data } = await submitPasskeyMfa(challengeToken, trustDevice);
			if (!ok) {
				if (data.code === "passkey_expired") {
					setChallengeToken(null);
					setMethods([]);
					setTrustDevice(false);
				}
				setError(authErrorText(data.code, t, "passkey.loginFailed"));
				setPhase("idle");
				return;
			}
			launchSuccessMorph(data.redirect, 0);
		} catch (err) {
			setError(isPasskeyCancellation(err) ? t("authError.passkeyCancelled") : t("authError.passkeyUnavailable"));
			setPhase("idle");
		}
	}

	function handlePasswordChange(next: string) {
		const added = next.length > password.length;
		setPassword(next);
		if (added) {
			// Consume one resting dot from the bottom border of the card per typed character!
			const diff = next.length - password.length;
			for (let i = 0; i < Math.min(diff, 4); i++) {
				consumeOneDot();
			}
		}
		if (next.length > 0 && error) {
			setError(null);
			if (phase === "wrong") setPhase("idle");
		}
	}

	async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const trimmed = email.trim().toLowerCase();
		if (!trimmed || !trimmed.includes("@")) {
			setError(t("auth.invalidEmail"));
			return;
		}

		// On touch devices (iOS/Android), close the keyboard so the falling dots animation is visible!
		if (isTouchScreen()) {
			passwordInputRef.current?.blur();
		}

		const domPassword = passwordInputRef.current?.value ?? "";
		const effectivePassword = password || domPassword;
		if (!password && domPassword) setPassword(domPassword);
		setPhase("checking");
		setError(null);
		const attemptLen = Math.max(effectivePassword.length, 6);

		try {
			const formData = new FormData(e.currentTarget);
			formData.set("email", trimmed);
			formData.set("password", effectivePassword);
			const { ok, data } = await submitLogin(formData);
			if (!ok) {
				setError(authErrorText(data.code, t, "auth.loginFailed"));
				setPhase("wrong");
				setShakeKey((value) => value + 1);
				// Wait one frame after error layout expands so Floor 1 & Floor 2 button rects are exact!
				requestAnimationFrame(() => dropDots(attemptLen));
				setPassword("");
				setTurnstileReset((value) => value + 1);
				if (!isTouchScreen()) {
					requestAnimationFrame(() => passwordInputRef.current?.focus());
				}
				return;
			}
			if (data.mfaRequired && data.challengeToken) {
				clearAllDots();
				setPhase("idle");
				setChallengeToken(data.challengeToken);
				setMethods(data.methods ?? []);
				return;
			}
			clearAllDots();
			setPhase("right");
			launchSuccessMorph(data.redirect, 1180);
		} catch (err) {
			setError(
				err instanceof DOMException && err.name === "TimeoutError"
					? t("auth.loginTimeout")
					: t("auth.loginUnreachable"),
			);
			setPhase("idle");
			setTurnstileReset((value) => value + 1);
		}
	}

	async function onSubmitCode(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		if (!challengeToken) return;
		setPhase("checking");
		setError(null);
		try {
			const { ok, data } = await submitMfaCode(challengeToken, code, trustDevice);
			if (!ok) {
				if (data.code === "passkey_expired") {
					setChallengeToken(null);
					setMethods([]);
					setCode("");
					setTrustDevice(false);
				}
				setError(authErrorText(data.code, t, "auth.codeMismatch"));
				setPhase("idle");
				return;
			}
			launchSuccessMorph(data.redirect, 0);
		} catch {
			setError(t("auth.loginUnreachable"));
			setPhase("idle");
		}
	}

	const loading = phase === "checking";

	// MFA verification screen (same compact responsive card)
	if (challengeToken) {
		const hasCodeMethods = methods.length === 0 || methods.includes("totp") || methods.includes("recovery");
		const canUsePasskey = methods.includes("passkey");
		const description = canUsePasskey
			? hasCodeMethods
				? t("auth.mfaPasskeyOrCodeDescription")
				: t("auth.mfaPasskeyDescription")
			: methods.length === 0 || methods.includes("recovery")
				? t("auth.mfaDescription")
				: t("auth.mfaCodeDescription");
		const codeLabel = methods.includes("recovery") ? t("auth.codeOrRecovery") : t("auth.codeLabel");

		return (
			<AuthShell icon={ShieldCheck} title={t("auth.mfaTitle")} description={description}>
				<form onSubmit={onSubmitCode} className="flex flex-col gap-4">
					{canUsePasskey && (
						<div className="space-y-3">
							<button
								type="button"
								disabled={loading}
								onClick={() => void onPasskeyMfa()}
								className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-black/[0.14] px-4 text-sm font-medium text-[#1f1f1f] transition-colors hover:bg-black/5 disabled:opacity-50 dark:border-white/[0.14] dark:text-[#e3e3e3] dark:hover:bg-white/10"
							>
								<KeyRound className="h-4 w-4" />
								{t("passkey.usePasskey")}
							</button>
							{hasCodeMethods && (
								<p className="text-center text-xs uppercase tracking-wide text-[#5f6368] dark:text-[#8e918f]">
									{t("passkey.orCode")}
								</p>
							)}
						</div>
					)}

					{hasCodeMethods && (
						<CleanField
							id="code"
							name="code"
							label={codeLabel}
							value={code}
							onChange={setCode}
							inputMode="text"
							autoComplete="one-time-code"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							autoFocus
							hasError={!!error}
							errorId="mfa-error"
							required
						/>
					)}

					{error && (
						<p id="mfa-error" role="alert" className="text-xs font-medium text-[#E51923] dark:text-[#ff7b82]">
							{error}
						</p>
					)}

					{!hasCodeMethods && (
						<p className="text-xs leading-5 text-[#444746] dark:text-[#c4c7c5]">
							{t("passkey.lostAllHint")}
						</p>
					)}

					<label className="flex cursor-pointer items-center gap-2.5 select-none text-sm text-[#444746] dark:text-[#c4c7c5]">
						<input
							type="checkbox"
							checked={trustDevice}
							onChange={(e) => setTrustDevice(e.target.checked)}
							disabled={loading}
							className="h-4 w-4 cursor-pointer rounded border-black/20 accent-[#E51923] dark:border-white/25"
						/>
						<span>{t("auth.trustDevice")}</span>
					</label>

					<div className="mt-2 flex flex-col gap-2.5">
						{hasCodeMethods && (
							<button
								type="submit"
								disabled={loading}
								className="inline-flex h-[46px] w-full cursor-pointer items-center justify-center rounded-[10px] bg-[#E51923] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#cf161f] active:scale-[0.99] disabled:opacity-50"
							>
								{loading ? t("auth.verifying") : t("auth.verify")}
							</button>
						)}
						<button
							type="button"
							className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-[10px] text-sm font-medium text-[#5f6368] transition-colors hover:bg-black/5 hover:text-[#1f1f1f] dark:text-[#9ca3af] dark:hover:bg-[#ffffff]/10 dark:hover:text-[#ffffff]"
							onClick={() => {
								setChallengeToken(null);
								setMethods([]);
								setCode("");
								setTrustDevice(false);
								setError(null);
							}}
						>
							{t("auth.backToSignIn")}
						</button>
					</div>
				</form>
			</AuthShell>
		);
	}

	// Single-screen compact corporate Falling Password login
	return (
		<AuthShell
			icon={Mail}
			title={adding ? t("auth.addAnother") : t("auth.loginHeading")}
			description={adding ? t("auth.addDescription") : t("auth.continueTo", { appName: branding.appName })}
			cardRef={cardRef}
			cardOverlay={<FallenDotsOverlay dots={dots} />}
			exiting={exiting}
			shakeKey={shakeKey}
		>
			{adding && <AppSlot app="email-client" name="provider-picker" onExternal={setExternalAccount} />}

			<form method="post" onSubmit={onSubmit} className="flex flex-col gap-4" hidden={externalAccount}>
				<CleanField
					id="email"
					name="email"
					type="email"
					label={t("auth.email")}
					placeholder="nome@empresa.com"
					value={email}
					onChange={(val) => {
						setEmail(val);
						if (error) setError(null);
					}}
					inputMode="email"
					autoComplete="username webauthn"
					autoCapitalize="none"
					autoCorrect="off"
					spellCheck={false}
					autoFocus
					disabled={loading || phase === "right"}
					hasError={!!error && !password && phase !== "wrong"}
					errorId="login-error"
					required
				/>

				<FallingPasswordField
					id="password"
					name="password"
					label={t("auth.password")}
					labelRight={
						<Link
							href="/forgot-password"
							tabIndex={-1}
							className="text-xs font-medium text-[#5f6368] transition-colors hover:text-[#E51923] dark:text-[#9ca3af] dark:hover:text-[#ffffff]"
						>
							{t("auth.forgotPassword")}
						</Link>
					}
					value={password}
					onChange={handlePasswordChange}
					phase={phase}
					hasError={!!error}
					errorId="login-error"
					boxRef={passwordBoxRef}
					inputRef={passwordInputRef}
					successOrbRef={successOrbRef}
					hideSuccessOrb={morphing}
					required
				/>

				{/* Smooth collapsing error alert between Password field and Submit button */}
				<div
					className={`grid transition-all duration-200 ease-out ${
						error ? "grid-rows-[1fr] opacity-100" : "-mt-2 grid-rows-[0fr] opacity-0"
					}`}
				>
					<div className="overflow-hidden">
						<p id="login-error" role="alert" className="text-xs font-medium text-[#E51923] dark:text-[#ff7b82]">
							{error}
						</p>
					</div>
				</div>

				<TurnstileField resetSignal={turnstileReset} />

				<SlotSubmitButton
					buttonRef={submitBtnRef}
					phase={phase}
					idleLabel={t("auth.signIn")}
					checkingLabel={t("auth.signingIn")}
					doneLabel={locale === "pt-BR" ? "Bem-vindo de volta" : "Welcome back"}
				/>

				<div className="relative my-0.5 flex items-center justify-center">
					<span className="h-px flex-1 bg-black/[0.08] dark:bg-[#ffffff]/[0.08]" />
					<span className="px-3 text-[11px] font-medium uppercase tracking-wider text-[#8e918f]">
						{locale === "pt-BR" ? "ou" : "or"}
					</span>
					<span className="h-px flex-1 bg-black/[0.08] dark:bg-[#ffffff]/[0.08]" />
				</div>

				<button
					ref={secondaryBtnRef}
					type="button"
					disabled={loading || phase === "right"}
					onClick={() => void onPasskey()}
					className="inline-flex h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-black/[0.12] bg-transparent px-4 text-sm font-medium text-[#1f1f1f] transition-colors hover:bg-black/[0.04] active:scale-[0.99] disabled:opacity-50 dark:border-[#ffffff]/[0.12] dark:text-[#e3e3e3] dark:hover:bg-[#ffffff]/[0.06]"
				>
					<KeyRound className="h-4 w-4 text-[#5f6368] dark:text-[#9ca3af]" />
					<span>{t("passkey.signIn")}</span>
				</button>
			</form>
		</AuthShell>
	);
}
