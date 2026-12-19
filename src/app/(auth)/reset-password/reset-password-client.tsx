"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Eye, EyeOff, LockKeyhole } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { AuthShell } from "@/components/auth/auth-shell";
import { confirmPasswordReset } from "./utils";

function PasswordInput({
	id,
	name,
	label,
	value,
	onChange,
	showPassword,
	onToggleShow,
	autoFocus,
	hasError,
	errorId,
}: {
	id: string;
	name: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	showPassword: boolean;
	onToggleShow: () => void;
	autoFocus?: boolean;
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
			<div className="relative">
				<input
					id={id}
					name={name}
					type={showPassword ? "text" : "password"}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					autoComplete="new-password"
					autoFocus={autoFocus}
					required
					aria-invalid={hasError ? true : undefined}
					aria-describedby={hasError ? errorId : undefined}
					className={`h-[52px] w-full rounded-[10px] border bg-black/[0.02] pr-11 pl-4 text-base text-[#1f1f1f] outline-none transition-colors dark:bg-[#ffffff]/[0.035] dark:text-[#f3f4f6] ${
						hasError
							? "border-[#E51923] focus:border-[#E51923]"
							: "border-black/[0.14] hover:border-black/[0.24] focus:border-[#E51923]/80 dark:border-[#ffffff]/[0.14] dark:hover:border-[#ffffff]/[0.24] dark:focus:border-[#ffffff]/[0.32]"
					}`}
				/>
				<button
					type="button"
					tabIndex={-1}
					onClick={onToggleShow}
					aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
					className="absolute top-1/2 right-2.5 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#5f6368] transition-colors hover:bg-black/5 hover:text-[#1f1f1f] dark:text-[#9ca3af] dark:hover:bg-[#ffffff]/10 dark:hover:text-[#ffffff]"
				>
					{showPassword ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}
				</button>
			</div>
		</div>
	);
}

export function ResetPasswordClient() {
	const { t } = useLanguage();
	const token = useSearchParams().get("token") ?? "";
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [done, setDone] = useState(false);

	async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (password !== confirm) {
			setError(t("auth.reset.mismatch"));
			return;
		}
		setLoading(true);
		setError(null);
		try {
			const result = await confirmPasswordReset(token, password);
			if (!result.ok) {
				setError(result.error ?? t("auth.reset.failed"));
				return;
			}
			setDone(true);
		} catch {
			setError(t("auth.serverUnreachable"));
		} finally {
			setLoading(false);
		}
	}

	if (!token) {
		return (
			<AuthShell icon={LockKeyhole} title={t("auth.reset.linkMissing")} description={t("auth.reset.linkMissingDescription")}>
				<Link
					href="/forgot-password"
					className="inline-flex h-[46px] w-full items-center justify-center rounded-[10px] bg-[#E51923] px-6 text-[15px] font-semibold text-white transition-colors hover:bg-[#cf161f]"
				>
					{t("auth.reset.requestNew")}
				</Link>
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
				<div className="space-y-5">
					<div
						role="status"
						className="flex items-start gap-3 rounded-[12px] border border-[#16a34a]/30 bg-[#16a34a]/10 px-4 py-3.5 text-sm leading-relaxed text-[#065f46] dark:text-[#a7f3d0]"
					>
						<CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#16a34a] dark:text-[#4ade80]" />
						<p>{t("auth.reset.doneDescription")}</p>
					</div>
					<Link
						href="/login"
						className="inline-flex h-[46px] w-full items-center justify-center rounded-[10px] bg-[#E51923] px-6 text-[15px] font-semibold text-white transition-colors hover:bg-[#cf161f] active:scale-[0.99]"
					>
						{t("auth.reset.goToSignIn")}
					</Link>
				</div>
			) : (
				<form onSubmit={onSubmit} className="flex flex-col gap-4">
					<PasswordInput
						id="password"
						name="password"
						label={t("auth.reset.newPassword")}
						value={password}
						onChange={(val) => {
							setPassword(val);
							if (error) setError(null);
						}}
						showPassword={showPassword}
						onToggleShow={() => setShowPassword((v) => !v)}
						autoFocus
						hasError={!!error}
						errorId="reset-error"
					/>

					<PasswordInput
						id="confirm"
						name="confirm"
						label={t("auth.reset.confirm")}
						value={confirm}
						onChange={(val) => {
							setConfirm(val);
							if (val.length > 0 && error) setError(null);
						}}
						showPassword={showPassword}
						onToggleShow={() => setShowPassword((v) => !v)}
						hasError={!!error}
						errorId="reset-error"
					/>

					{error && (
						<p id="reset-error" role="alert" className="text-xs font-medium text-[#E51923] dark:text-[#ff7b82]">
							{error}
						</p>
					)}

					<button
						type="submit"
						disabled={loading || password.length < 8}
						className="mt-1 inline-flex h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#E51923] px-6 text-[15px] font-semibold text-white shadow-[0_6px_20px_-6px_rgba(229,25,35,0.5)] transition-colors hover:bg-[#cf161f] active:scale-[0.99] disabled:opacity-50"
					>
						{loading && (
							<span
								aria-hidden="true"
								className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
							/>
						)}
						<span>{loading ? t("common.saving") : t("auth.reset.setNew")}</span>
					</button>
				</form>
			)}
		</AuthShell>
	);
}
