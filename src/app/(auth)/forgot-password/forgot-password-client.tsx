"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, KeyRound } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { AuthShell } from "@/components/auth/auth-shell";
import { SlingshotField } from "@/components/auth/slingshot-field";
import { TurnstileField } from "@/components/auth/turnstile";
import { requestPasswordReset } from "./utils";

export function ForgotPasswordClient() {
	const { t } = useLanguage();
	const [email, setEmail] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [sent, setSent] = useState(false);
	const [turnstileReset, setTurnstileReset] = useState(0);
	const [rejectTrigger, setRejectTrigger] = useState(0);

	async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const trimmed = email.trim();
		if (!trimmed || !trimmed.includes("@")) {
			setError(t("auth.invalidEmail"));
			setRejectTrigger((n) => n + 1);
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
				setRejectTrigger((n) => n + 1);
				setTurnstileReset((value) => value + 1);
				return;
			}
			setSent(true);
		} catch {
			setError(t("auth.serverUnreachable"));
			setRejectTrigger((n) => n + 1);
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
				<div className="space-y-6">
					<div
						role="status"
						className="flex items-start gap-3 rounded-2xl border border-[#10b981]/30 bg-[#10b981]/10 px-4 py-3.5 text-sm leading-relaxed text-[#065f46] dark:text-[#a7f3d0]"
					>
						<CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#10b981]" />
						<p>{t("auth.forgot.sent")}</p>
					</div>
					<div className="flex justify-end">
						<Link
							href="/login"
							className="inline-flex h-10 items-center justify-center rounded-full bg-[#E51923] px-7 text-sm font-medium text-white transition-colors hover:bg-[#cf161f] active:scale-[0.98]"
						>
							{t("auth.backToSignIn")}
						</Link>
					</div>
				</div>
			) : (
				<form onSubmit={onSubmit} className="flex flex-col">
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
						autoComplete="email"
						autoFocus
						hasError={!!error}
						errorId="forgot-error"
						rejectTrigger={rejectTrigger}
						status={loading ? "checking" : error ? "error" : "idle"}
						required
					/>

					<p className="mt-2.5 text-xs leading-5 text-[#444746] dark:text-[#c4c7c5]">
						{t("auth.forgot.hint")}
					</p>

					{error && (
						<p id="forgot-error" role="alert" className="mt-3 text-xs font-medium text-[#b3261e] dark:text-[#f2b8b5]">
							{error}
						</p>
					)}

					<div className="mt-4">
						<TurnstileField resetSignal={turnstileReset} />
					</div>

					<div className="mt-8 flex flex-wrap items-center justify-between gap-3">
						<Link
							href="/login"
							className="rounded-full px-3 py-2 text-sm font-medium text-[#E51923] transition-colors hover:bg-[#E51923]/10 dark:text-[#ff7b82] dark:hover:bg-[#ff7b82]/10"
						>
							{t("auth.backToSignIn")}
						</Link>
						<button
							type="submit"
							disabled={loading}
							className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#E51923] px-7 text-sm font-medium text-white transition-colors hover:bg-[#cf161f] active:scale-[0.98] disabled:opacity-50"
						>
							{loading ? t("auth.sending") : t("auth.sendReset")}
						</button>
					</div>
				</form>
			)}
		</AuthShell>
	);
}
