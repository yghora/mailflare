"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, LockKeyhole } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { AuthShell } from "@/components/auth/auth-shell";
import { SlingshotField } from "@/components/auth/slingshot-field";
import { confirmPasswordReset } from "./utils";

export function ResetPasswordClient() {
	const { t } = useLanguage();
	const token = useSearchParams().get("token") ?? "";
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [done, setDone] = useState(false);
	const [rejectTrigger, setRejectTrigger] = useState(0);

	async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (password !== confirm) {
			setError(t("auth.reset.mismatch"));
			setRejectTrigger((n) => n + 1);
			return;
		}
		setLoading(true);
		setError(null);
		try {
			const result = await confirmPasswordReset(token, password);
			if (!result.ok) {
				setError(result.error ?? t("auth.reset.failed"));
				setRejectTrigger((n) => n + 1);
				return;
			}
			setDone(true);
		} catch {
			setError(t("auth.serverUnreachable"));
			setRejectTrigger((n) => n + 1);
		} finally {
			setLoading(false);
		}
	}

	if (!token) {
		return (
			<AuthShell icon={LockKeyhole} title={t("auth.reset.linkMissing")} description={t("auth.reset.linkMissingDescription")}>
				<div className="flex justify-end">
					<Link
						href="/forgot-password"
						className="inline-flex h-10 items-center justify-center rounded-full bg-[#E51923] px-7 text-sm font-medium text-white transition-colors hover:bg-[#cf161f]"
					>
						{t("auth.reset.requestNew")}
					</Link>
				</div>
			</AuthShell>
		);
	}

	return (
		<AuthShell
			icon={LockKeyhole}
			title={done ? t("auth.reset.updated") : t("auth.reset.chooseNew")}
			description={done ? t("auth.reset.doneDescription") : t("auth.reset.description")}
		>
			{done ? (
				<div className="space-y-6">
					<div
						role="status"
						className="flex items-start gap-3 rounded-2xl border border-[#10b981]/30 bg-[#10b981]/10 px-4 py-3.5 text-sm leading-relaxed text-[#065f46] dark:text-[#a7f3d0]"
					>
						<CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#10b981]" />
						<p>{t("auth.reset.doneDescription")}</p>
					</div>
					<div className="flex justify-end">
						<Link
							href="/login"
							className="inline-flex h-10 items-center justify-center rounded-full bg-[#E51923] px-7 text-sm font-medium text-white transition-colors hover:bg-[#cf161f] active:scale-[0.98]"
						>
							{t("auth.reset.goToSignIn")}
						</Link>
					</div>
				</div>
			) : (
				<form onSubmit={onSubmit} className="flex flex-col space-y-4">
					<SlingshotField
						id="password"
						name="password"
						type={showPassword ? "text" : "password"}
						label={t("auth.reset.newPassword")}
						value={password}
						onChange={(val) => {
							setPassword(val);
							if (error) setError(null);
						}}
						autoComplete="new-password"
						autoFocus
						hasError={!!error}
						errorId="reset-error"
						status={loading ? "checking" : error ? "error" : "idle"}
						required
					/>

					<SlingshotField
						id="confirm"
						name="confirm"
						type={showPassword ? "text" : "password"}
						label={t("auth.reset.confirm")}
						value={confirm}
						onChange={(val) => {
							setConfirm(val);
							if (val.length > 0 && error) setError(null);
						}}
						autoComplete="new-password"
						hasError={!!error}
						errorId="reset-error"
						rejectTrigger={rejectTrigger}
						clearOnLaunch
						status={loading ? "checking" : error ? "error" : "idle"}
						required
					/>

					<label className="inline-flex w-fit cursor-pointer items-center gap-3 select-none text-sm text-[#1f1f1f] dark:text-[#e3e3e3]">
						<input
							type="checkbox"
							checked={showPassword}
							onChange={(e) => setShowPassword(e.target.checked)}
							className="h-4 w-4 cursor-pointer rounded border-[#747775] accent-[#E51923]"
						/>
						<span>{t("auth.showPassword")}</span>
					</label>

					{error && (
						<p id="reset-error" role="alert" className="text-xs font-medium text-[#b3261e] dark:text-[#f2b8b5]">
							{error}
						</p>
					)}

					<div className="pt-4 flex justify-end">
						<button
							type="submit"
							disabled={loading || password.length < 8}
							className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#E51923] px-7 text-sm font-medium text-white transition-colors hover:bg-[#cf161f] active:scale-[0.98] disabled:opacity-50"
						>
							{loading ? t("common.saving") : t("auth.reset.setNew")}
						</button>
					</div>
				</form>
			)}
		</AuthShell>
	);
}
