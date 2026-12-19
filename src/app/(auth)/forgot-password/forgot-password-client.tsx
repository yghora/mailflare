"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, KeyRound } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { AuthShell } from "@/components/auth/auth-shell";
import { TurnstileField } from "@/components/auth/turnstile";
import { requestPasswordReset } from "./utils";

export function ForgotPasswordClient() {
	const { t } = useLanguage();
	const [email, setEmail] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [sent, setSent] = useState(false);
	const [turnstileReset, setTurnstileReset] = useState(0);

	async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const trimmed = email.trim();
		if (!trimmed || !trimmed.includes("@")) {
			setError(t("auth.invalidEmail"));
			return;
		}
		setLoading(true);
		setError(null);
		try {
			const formData = new FormData(event.currentTarget);
			formData.set("email", trimmed);
			const result = await requestPasswordReset(formData);
			if (!result.ok) {
				setError(result.error ?? t("auth.forgot.error"));
				setTurnstileReset((value) => value + 1);
				return;
			}
			setSent(true);
		} catch {
			setError(t("auth.serverUnreachable"));
			setTurnstileReset((value) => value + 1);
		} finally {
			setLoading(false);
		}
	}

	return (
		<AuthShell
			icon={KeyRound}
			title={t("auth.forgot.title")}
			description={sent ? undefined : t("auth.forgot.description")}
		>
			{sent ? (
				<div className="space-y-5">
					<div
						role="status"
						className="flex items-start gap-3 rounded-[12px] border border-[#16a34a]/30 bg-[#16a34a]/10 px-4 py-3.5 text-sm leading-relaxed text-[#065f46] dark:text-[#a7f3d0]"
					>
						<CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#16a34a] dark:text-[#4ade80]" />
						<p>{t("auth.forgot.sent")}</p>
					</div>
					<Link
						href="/login"
						className="inline-flex h-[46px] w-full items-center justify-center rounded-[10px] bg-[#E51923] px-6 text-[15px] font-semibold text-white transition-colors hover:bg-[#cf161f] active:scale-[0.99]"
					>
						{t("auth.backToSignIn")}
					</Link>
				</div>
			) : (
				<form onSubmit={onSubmit} className="flex flex-col gap-4">
					<div>
						<label
							htmlFor="email"
							className={`mb-1.5 block text-[13px] font-medium transition-colors duration-150 ${
								error
									? "text-[#E51923] dark:text-[#ff7b82]"
									: "text-[#444746] dark:text-[#c4c7c5]"
							}`}
						>
							{t("auth.email")}
						</label>
						<input
							id="email"
							name="email"
							type="email"
							value={email}
							onChange={(e) => {
								setEmail(e.target.value);
								if (error) setError(null);
							}}
							placeholder="nome@empresa.com"
							inputMode="email"
							autoComplete="email"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							autoFocus
							required
							aria-invalid={error ? true : undefined}
							aria-describedby={error ? "forgot-error" : undefined}
							className={`h-[52px] w-full rounded-[10px] border bg-black/[0.02] px-4 text-base text-[#1f1f1f] outline-none transition-colors placeholder:text-[#8e918f]/60 dark:bg-[#ffffff]/[0.035] dark:text-[#f3f4f6] ${
								error
									? "border-[#E51923] focus:border-[#E51923]"
									: "border-black/[0.14] hover:border-black/[0.24] focus:border-[#E51923]/80 dark:border-[#ffffff]/[0.14] dark:hover:border-[#ffffff]/[0.24] dark:focus:border-[#ffffff]/[0.32]"
							}`}
						/>
						<p className="mt-2 text-xs leading-5 text-[#5f6368] dark:text-[#9ca3af]">
							{t("auth.forgot.hint")}
						</p>
					</div>

					{error && (
						<p id="forgot-error" role="alert" className="text-xs font-medium text-[#E51923] dark:text-[#ff7b82]">
							{error}
						</p>
					)}

					<TurnstileField resetSignal={turnstileReset} />

					<div className="mt-1 flex flex-col gap-2.5">
						<button
							type="submit"
							disabled={loading}
							className="inline-flex h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#E51923] px-6 text-[15px] font-semibold text-white shadow-[0_6px_20px_-6px_rgba(229,25,35,0.5)] transition-colors hover:bg-[#cf161f] active:scale-[0.99] disabled:opacity-60"
						>
							{loading && (
								<span
									aria-hidden="true"
									className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
								/>
							)}
							<span>{loading ? t("auth.sending") : t("auth.sendReset")}</span>
						</button>
						<Link
							href="/login"
							className="inline-flex h-10 w-full items-center justify-center rounded-[10px] text-sm font-medium text-[#5f6368] transition-colors hover:bg-black/5 hover:text-[#1f1f1f] dark:text-[#9ca3af] dark:hover:bg-[#ffffff]/10 dark:hover:text-[#ffffff]"
						>
							{t("auth.backToSignIn")}
						</Link>
					</div>
				</form>
			)}
		</AuthShell>
	);
}
