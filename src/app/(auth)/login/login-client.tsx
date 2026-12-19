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
				aria-invalid={hasError ? true : undefined}
				aria-describedby={hasError ? errorId : undefined}
				className={`h-[56px] w-full rounded-[12px] border bg-black/[0.02] px-4 text-base text-[#1f1f1f] outline-none transition-colors placeholder:text-[#8e918f]/65 dark:bg-white/[0.035] dark:text-[#f3f4f6] ${
					hasError
						? "border-[#E51923] focus:border-[#E51923]"
						: "border-black/[0.15] hover:border-black/[0.25] focus:border-[#E51923]/80 dark:border-white/[0.14] dark:hover:border-white/[0.24] dark:focus:border-[#E51923]/85"
				}`}
			/>
		</div>
	);
}

export function LoginClient({ adding = false }: { adding?: boolean }) {
	const { t, locale } = useLanguage();
	const branding = useBranding();
	const router = useRouter();

	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [turnstileReset, setTurnstileReset] = useState(0);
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

	async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const trimmed = email.trim().toLowerCase();
		if (!trimmed || !trimmed.includes("@")) {
			setError(t("auth.invalidEmail"));
			return;
		}
		setLoading(true);
		setError(null);

		try {
			const formData = new FormData(e.currentTarget);
			formData.set("email", trimmed);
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
			window.setTimeout(() => finish(data.redirect), 1420);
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
								className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-[#8e918f]/40 px-4 text-sm font-medium text-[#1f1f1f] transition-colors hover:bg-black/5 disabled:opacity-50 dark:border-white/[0.14] dark:text-[#e3e3e3] dark:hover:bg-white/10"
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

					<div className="mt-2 flex flex-col gap-2.5">
						{hasCodeMethods && (
							<button
								type="submit"
								disabled={loading}
								className="inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-[12px] bg-[#E51923] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#cf161f] active:scale-[0.99] disabled:opacity-50"
							>
								{loading ? t("auth.verifying") : t("auth.verify")}
							</button>
						)}
						<button
							type="button"
							className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-[12px] text-sm font-medium text-[#5f6368] transition-colors hover:bg-black/5 hover:text-[#1f1f1f] dark:text-[#9ca3af] dark:hover:bg-white/10 dark:hover:text-white"
							onClick={() => {
								setChallengeToken(null);
								setMethods([]);
								setCode("");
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

	// Single-screen compact responsive login (Email + Slingshot Password)
	return (
		<AuthShell
			icon={Mail}
			title={adding ? t("auth.addAnother") : t("auth.loginHeading")}
			description={adding ? t("auth.addDescription") : t("auth.continueTo", { appName: branding.appName })}
		>
			<SlingshotSuccessOverlay
				open={loginSucceeded}
				dotCount={password.length}
				label={locale === "pt-BR" ? `Entrando no ${branding.appName}...` : `Opening ${branding.appName}...`}
			/>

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
					hasError={!!error && !password}
					errorId="login-error"
					required
				/>

				<SlingshotField
					id="password"
					name="password"
					type="password"
					label={t("auth.password")}
					labelRight={
						<Link
							href="/forgot-password"
							tabIndex={-1}
							className="text-xs font-medium text-[#E51923] transition-colors hover:underline dark:text-[#ff7b82]"
						>
							{t("auth.forgotPassword")}
						</Link>
					}
					value={password}
					onChange={(val) => {
						setPassword(val);
						if (val.length > 0 && error) setError(null);
					}}
					autoComplete="current-password"
					hasError={!!error}
					errorId="login-error"
					rejectTrigger={passwordRejectTrigger}
					clearOnLaunch
					showPasswordToggle
					status={loginSucceeded ? "success" : loading ? "checking" : error ? "error" : "idle"}
					required
				/>

				{error && (
					<p id="login-error" role="alert" className="pt-1 text-xs font-medium text-[#E51923] dark:text-[#ff7b82]">
						{error}
					</p>
				)}

				<TurnstileField resetSignal={turnstileReset} />

				<button
					type="submit"
					disabled={loading}
					className="mt-2 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[#E51923] px-6 text-[15px] font-semibold text-white shadow-[0_6px_20px_-6px_rgba(229,25,35,0.55)] transition-all hover:bg-[#cf161f] active:scale-[0.99] disabled:opacity-60"
				>
					{loading && (
						<span
							aria-hidden="true"
							className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
						/>
					)}
					<span>{loading ? t("auth.signingIn") : t("auth.signIn")}</span>
				</button>

				<div className="relative my-1 flex items-center justify-center">
					<span className="h-px flex-1 bg-black/[0.08] dark:bg-white/[0.08]" />
					<span className="px-3 text-[11px] font-medium uppercase tracking-wider text-[#8e918f]">
						{locale === "pt-BR" ? "ou" : "or"}
					</span>
					<span className="h-px flex-1 bg-black/[0.08] dark:bg-white/[0.08]" />
				</div>

				<button
					type="button"
					disabled={loading}
					onClick={() => void onPasskey()}
					className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-black/[0.1] bg-transparent px-4 text-sm font-medium text-[#1f1f1f] transition-colors hover:bg-black/[0.04] active:scale-[0.99] disabled:opacity-50 dark:border-white/[0.12] dark:text-[#e3e3e3] dark:hover:bg-white/[0.06]"
				>
					<KeyRound className="h-4 w-4 text-[#E51923] dark:text-[#ff7b82]" />
					<span>{t("passkey.signIn")}</span>
				</button>
			</form>
		</AuthShell>
	);
}
