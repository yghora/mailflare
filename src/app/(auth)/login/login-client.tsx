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
import { ChevronDown, KeyRound, Mail, ShieldCheck, User } from "@/components/icons";
import { useBranding } from "@/components/branding-provider";
import { useLanguage } from "@/components/language-provider";
import { AppSlot } from "@/plugins/app-pages";
import { AuthShell } from "@/components/auth/auth-shell";
import { SlingshotField, SlingshotSuccessOverlay } from "@/components/auth/slingshot-field";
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

function MaterialField({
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
}: {
	id: string;
	name: string;
	type?: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	autoComplete?: string;
	autoFocus?: boolean;
	inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
	autoCapitalize?: string;
	autoCorrect?: string;
	spellCheck?: boolean;
	required?: boolean;
	hasError?: boolean;
	errorId?: string;
}) {
	return (
		<div className="relative">
			<input
				id={id}
				name={name}
				type={type}
				value={value}
				onChange={(e) => onChange(e.target.value)}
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
				className={`peer h-14 w-full rounded-[4px] border bg-transparent px-4 text-base text-[#1f1f1f] outline-none transition-colors dark:text-[#e3e3e3] ${
					hasError
						? "border-[#b3261e] focus:border-2 focus:border-[#b3261e] dark:border-[#f2b8b5] dark:focus:border-[#f2b8b5]"
						: "border-[#747775] hover:border-[#1f1f1f] focus:border-2 focus:border-[#E51923] dark:border-[#8e918f] dark:hover:border-[#e3e3e3] dark:focus:border-[#ff7b82]"
				}`}
			/>
			<label
				htmlFor={id}
				className={`pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 bg-[#ffffff] px-1 text-base transition-all duration-150 peer-focus:top-0 peer-focus:text-xs peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:text-xs dark:bg-[#0e0e0e] ${
					hasError
						? "text-[#b3261e] dark:text-[#f2b8b5]"
						: "text-[#444746] peer-focus:text-[#E51923] dark:text-[#c4c7c5] dark:peer-focus:text-[#ff7b82]"
				}`}
			>
				{label}
			</label>
		</div>
	);
}

export function LoginClient({ adding = false }: { adding?: boolean }) {
	const { t, locale } = useLanguage();
	const branding = useBranding();
	const router = useRouter();

	const [step, setStep] = useState<"email" | "password">("email");
	const [email, setEmail] = useState("");
	const [displayName, setDisplayName] = useState<string | null>(null);
	const [password, setPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);

	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [turnstileReset, setTurnstileReset] = useState(0);
	const [emailRejectTrigger, setEmailRejectTrigger] = useState(0);
	const [passwordRejectTrigger, setPasswordRejectTrigger] = useState(0);
	const [loginSucceeded, setLoginSucceeded] = useState(false);

	// Set once the password is accepted for an account with a second factor.
	const [challengeToken, setChallengeToken] = useState<string | null>(null);
	const [methods, setMethods] = useState<string[]>([]);
	const [code, setCode] = useState("");
	const runningRef = useRef(false);

	// Set while another kind of account is being added: its app shows its own sign-in instead of this form.
	const [externalAccount, setExternalAccount] = useState(false);

	const finish = useCallback(
		(redirect?: string) => {
			router.replace(redirect ?? "/");
			router.refresh();
		},
		[router],
	);

	// Offer saved passkeys through the browser's credential picker (conditional mediation).
	useEffect(() => {
		let cancelled = false;
		if (!browserSupportsWebAuthn()) return;
		void (async () => {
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
				setLoading(true);
				const { ok, data } = await finishPasskeyLogin(options, response);
				if (ok) finish(data.redirect);
			} catch {
				// Ignore cancelled or unavailable autofill prompts on load.
			} finally {
				if (!cancelled) setLoading(false);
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
		setLoading(true);
		setError(null);
		try {
			const { ok, data } = await submitPasskeyLogin();
			if (!ok) {
				setError(authErrorText(data.code, t, "passkey.loginFailed"));
				return;
			}
			finish(data.redirect);
		} catch (err) {
			setError(isPasskeyCancellation(err) ? t("authError.passkeyCancelled") : t("authError.passkeyUnavailable"));
		} finally {
			setLoading(false);
		}
	}

	async function onPasskeyMfa() {
		if (!challengeToken) return;
		setLoading(true);
		setError(null);
		try {
			const { ok, data } = await submitPasskeyMfa(challengeToken);
			if (!ok) {
				if (data.code === "passkey_expired") {
					setChallengeToken(null);
					setMethods([]);
				}
				setError(authErrorText(data.code, t, "passkey.loginFailed"));
				return;
			}
			finish(data.redirect);
		} catch (err) {
			setError(isPasskeyCancellation(err) ? t("authError.passkeyCancelled") : t("authError.passkeyUnavailable"));
		} finally {
			setLoading(false);
		}
	}

	async function onEmailStepSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const trimmed = email.trim().toLowerCase();
		if (!trimmed || !trimmed.includes("@")) {
			setError(t("auth.invalidEmail"));
			return;
		}
		setLoading(true);
		setError(null);
		try {
			const res = await fetch("/api/auth/login/check-email", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ email: trimmed }),
			});
			const data = (await res.json().catch(() => ({}))) as {
				exists?: boolean;
				disabled?: boolean;
				displayName?: string | null;
				code?: string;
			};
			if (!res.ok) {
				if (data.code === "invalid_request") {
					setError(t("auth.invalidEmail"));
				} else {
					setError(authErrorText(data.code, t, "auth.loginFailed"));
				}
				setEmailRejectTrigger((n) => n + 1);
				return;
			}
			if (!data.exists) {
				setError(
					locale === "pt-BR"
						? `Não foi possível encontrar sua conta do ${branding.appName}. Verifique se o e-mail foi digitado corretamente.`
						: `Couldn't find your ${branding.appName} account. Check if the email was typed correctly.`,
				);
				setEmailRejectTrigger((n) => n + 1);
				return;
			}
			if (data.disabled) {
				setError(authErrorText("account_disabled", t, "auth.loginFailed"));
				setEmailRejectTrigger((n) => n + 1);
				return;
			}
			setEmail(trimmed);
			setDisplayName(data.displayName ?? null);
			setError(null);
			setStep("password");
		} catch {
			setError(t("auth.loginFailed"));
		} finally {
			setLoading(false);
		}
	}

	async function onPasswordSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setLoading(true);
		setError(null);

		try {
			const formData = new FormData(e.currentTarget);
			formData.set("email", email.trim());
			formData.set("password", password);
			const { ok, data } = await submitLogin(formData);
			if (!ok) {
				setError(authErrorText(data.code, t, "auth.loginFailed"));
				setPasswordRejectTrigger((n) => n + 1);
				setTurnstileReset((value) => value + 1);
				return;
			}
			if (data.mfaRequired && data.challengeToken) {
				setChallengeToken(data.challengeToken);
				setMethods(data.methods ?? []);
				return;
			}
			setLoginSucceeded(true);
			window.setTimeout(() => finish(data.redirect), 680);
		} catch (err) {
			setError(
				err instanceof DOMException && err.name === "TimeoutError"
					? t("auth.loginTimeout")
					: t("auth.loginUnreachable"),
			);
			setTurnstileReset((value) => value + 1);
		} finally {
			setLoading(false);
		}
	}

	async function onSubmitCode(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		if (!challengeToken) return;
		setLoading(true);
		setError(null);
		try {
			const { ok, data } = await submitMfaCode(challengeToken, code);
			if (!ok) {
				if (data.code === "passkey_expired") {
					setChallengeToken(null);
					setMethods([]);
					setCode("");
				}
				setError(authErrorText(data.code, t, "auth.codeMismatch"));
				return;
			}
			finish(data.redirect);
		} catch {
			setError(t("auth.loginUnreachable"));
		} finally {
			setLoading(false);
		}
	}

	// Step 3: MFA verification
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
				<form onSubmit={onSubmitCode} className="flex flex-col gap-6">
					{canUsePasskey && (
						<div className="space-y-4">
							<button
								type="button"
								disabled={loading}
								onClick={() => void onPasskeyMfa()}
								className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#747775] px-6 text-sm font-medium text-[#1f1f1f] transition-colors hover:bg-black/5 disabled:opacity-50 dark:border-[#8e918f] dark:text-[#e3e3e3] dark:hover:bg-white/10"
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
						<MaterialField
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
						<p id="mfa-error" role="alert" className="text-xs font-medium text-[#b3261e] dark:text-[#f2b8b5]">
							{error}
						</p>
					)}

					{!hasCodeMethods && (
						<p className="text-xs leading-5 text-[#444746] dark:text-[#c4c7c5]">
							{t("passkey.lostAllHint")}
						</p>
					)}

					<div className="mt-4 flex items-center justify-between gap-3">
						<button
							type="button"
							className="cursor-pointer rounded-full px-4 py-2.5 text-sm font-medium text-[#E51923] transition-colors hover:bg-[#E51923]/10 dark:text-[#ff7b82] dark:hover:bg-[#ff7b82]/10"
							onClick={() => {
								setChallengeToken(null);
								setMethods([]);
								setCode("");
								setError(null);
							}}
						>
							{t("auth.backToSignIn")}
						</button>
						{hasCodeMethods && (
							<button
								type="submit"
								disabled={loading}
								className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#E51923] px-6 text-sm font-medium text-white transition-colors hover:bg-[#cf161f] disabled:opacity-50"
							>
								{loading ? t("auth.verifying") : t("auth.verify")}
							</button>
						)}
					</div>
				</form>
			</AuthShell>
		);
	}

	// Step 2: Password entry with clickable email chip on the left (Google Material 3 style)
	if (step === "password" && !externalAccount) {
		const emailChip = (
			<button
				type="button"
				onClick={() => {
					setStep("email");
					setPassword("");
					setError(null);
				}}
				className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-full border border-[#747775]/60 px-3 py-1.5 text-sm font-medium text-[#1f1f1f] transition-colors hover:bg-black/5 dark:border-[#8e918f]/60 dark:text-[#e3e3e3] dark:hover:bg-white/10"
			>
				<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E51923]/15 text-[#E51923] dark:bg-[#ff7b82]/20 dark:text-[#ff7b82]">
					<User className="h-3.5 w-3.5" />
				</span>
				<span className="truncate">{email}</span>
				<ChevronDown className="h-4 w-4 shrink-0 opacity-70" />
			</button>
		);

		const step2Title = displayName
			? locale === "pt-BR"
				? `Olá, ${displayName}`
				: `Hi, ${displayName}`
			: t("auth.welcome");

		return (
			<AuthShell icon={Mail} title={step2Title} description={emailChip}>
				<SlingshotSuccessOverlay
					open={loginSucceeded}
					label={locale === "pt-BR" ? `Entrando no ${branding.appName}...` : `Opening ${branding.appName}...`}
				/>
				<form method="post" onSubmit={onPasswordSubmit} className="flex flex-col">
					<input type="hidden" name="email" value={email} />

					<SlingshotField
						id="password"
						name="password"
						type={showPassword ? "text" : "password"}
						label={t("auth.password")}
						value={password}
						onChange={(val) => {
							setPassword(val);
							if (val.length > 0 && error) setError(null);
						}}
						autoComplete="current-password"
						autoFocus
						hasError={!!error}
						errorId="login-error"
						rejectTrigger={passwordRejectTrigger}
						clearOnLaunch
						status={loginSucceeded ? "success" : loading ? "checking" : error ? "error" : "idle"}
						required
					/>

					<label className="mt-3 inline-flex w-fit cursor-pointer items-center gap-3 select-none text-sm text-[#1f1f1f] dark:text-[#e3e3e3]">
						<input
							type="checkbox"
							checked={showPassword}
							onChange={(e) => setShowPassword(e.target.checked)}
							className="h-4 w-4 cursor-pointer rounded border-[#747775] accent-[#E51923]"
						/>
						<span>{t("auth.showPassword")}</span>
					</label>

					{error && (
						<p id="login-error" role="alert" className="mt-3 text-xs font-medium text-[#b3261e] dark:text-[#f2b8b5]">
							{error}
						</p>
					)}

					<div className="mt-4">
						<TurnstileField resetSignal={turnstileReset} />
					</div>

					<div className="mt-10 flex flex-wrap items-center justify-between gap-3">
						<Link
							href="/forgot-password"
							className="rounded-full px-3 py-2 text-sm font-medium text-[#E51923] transition-colors hover:bg-[#E51923]/10 dark:text-[#ff7b82] dark:hover:bg-[#ff7b82]/10"
						>
							{t("auth.forgotPassword")}
						</Link>
						<button
							type="submit"
							disabled={loading}
							className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#E51923] px-7 text-sm font-medium text-white transition-colors hover:bg-[#cf161f] active:scale-[0.98] disabled:opacity-50"
						>
							{loading ? t("auth.signingIn") : t("auth.next")}
						</button>
					</div>
				</form>
			</AuthShell>
		);
	}

	// Step 1: Email entry (Google Material 3 style)
	return (
		<AuthShell
			icon={Mail}
			title={adding ? t("auth.addAnother") : t("auth.loginHeading")}
			description={adding ? t("auth.addDescription") : t("auth.continueTo", { appName: branding.appName })}
		>
			{adding && <AppSlot app="email-client" name="provider-picker" onExternal={setExternalAccount} />}

			<form onSubmit={onEmailStepSubmit} className="flex flex-col" hidden={externalAccount}>
				<SlingshotField
					id="email"
					name="email"
					type="email"
					label={t("auth.email")}
					value={email}
					onChange={(val) => {
						setEmail(val);
						if (error) setError(null);
					}}
					autoComplete="username webauthn"
					autoFocus
					hasError={!!error}
					errorId="login-error"
					rejectTrigger={emailRejectTrigger}
					status={loading ? "checking" : error ? "error" : "idle"}
					required
				/>

				{error && (
					<p id="login-error" role="alert" className="mt-2.5 text-xs font-medium text-[#b3261e] dark:text-[#f2b8b5]">
						{error}
					</p>
				)}

				<div className="mt-2.5">
					<Link
						href="/forgot-password"
						className="inline-block rounded px-1 py-0.5 text-sm font-medium text-[#E51923] transition-colors hover:bg-[#E51923]/10 dark:text-[#ff7b82] dark:hover:bg-[#ff7b82]/10"
					>
						{t("auth.forgotPassword")}
					</Link>
				</div>

				<p className="mt-8 text-sm leading-5 text-[#444746] dark:text-[#c4c7c5]">
					{t("auth.privateWindowHint")}
				</p>

				<div className="mt-10 flex flex-wrap items-center justify-end gap-3">
					<button
						type="button"
						disabled={loading}
						onClick={() => void onPasskey()}
						className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-medium text-[#E51923] transition-colors hover:bg-[#E51923]/10 disabled:opacity-50 dark:text-[#ff7b82] dark:hover:bg-[#ff7b82]/10"
					>
						<KeyRound className="h-4 w-4" />
						{t("passkey.signIn")}
					</button>
					<button
						type="submit"
						disabled={loading}
						className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#E51923] px-7 text-sm font-medium text-white transition-colors hover:bg-[#cf161f] active:scale-[0.98] disabled:opacity-50"
					>
						{loading ? (locale === "pt-BR" ? "Verificando..." : "Checking...") : t("auth.next")}
					</button>
				</div>
			</form>
		</AuthShell>
	);
}
