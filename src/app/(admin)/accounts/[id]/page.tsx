"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Upload } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ProgressiveAvatarImage } from "@/components/progressive-avatar-image";
import { Label } from "@/components/ui/label";
import { useSecurityStatus } from "@/components/settings/security-status-store";
import { StepUpDialog } from "@/components/settings/step-up-dialog";
import { STORAGE_QUOTA_PRESETS, normalizedQuotaSelectValue } from "@/lib/storage/quota";
import type { ManagedAccount } from "./types";
import {
	fetchManagedAccount,
	getManagedAccountAvatarUrl,
	saveManagedAccount,
	uploadManagedAccountAvatar,
} from "./utils";

/** The server stores a blank address as none, so "" and null are the same saved value. */
function normalizeForwarding(value: string | null | undefined): string | null {
	return value?.trim() || null;
}

export default function AccountDetailsPage() {
	const { t, locale } = useLanguage();
	const { id } = useParams<{ id: string }>();
	const [account, setAccount] = useState<ManagedAccount | null>(null);
	const [saving, setSaving] = useState(false);
	const [message, setMessage] = useState<string | null>(null);
	const [avatarVersion, setAvatarVersion] = useState(0);
	// The addresses as stored: changing either asks the administrator to confirm it is them.
	const [savedForwarding, setSavedForwarding] = useState<string | null>(null);
	const [savedResetEmail, setSavedResetEmail] = useState<string | null>(null);
	const [confirmingForwarding, setConfirmingForwarding] = useState(false);
	const [confirmingResetEmail, setConfirmingResetEmail] = useState(false);
	const { status: securityStatus } = useSecurityStatus();

	useEffect(() => {
		void fetchManagedAccount(id)
			.then((loaded) => {
				setAccount(loaded);
				setSavedForwarding(normalizeForwarding(loaded.forwardingEmail));
				setSavedResetEmail(normalizeForwarding(loaded.resetEmail));
			})
			.catch((error) => setMessage(error instanceof Error ? error.message : t("account.loadFailed")));
	}, [id, t]);

	function onSave() {
		if (!account) return;
		const forwardingChanged = account.canForwardEmail && normalizeForwarding(account.forwardingEmail) !== savedForwarding;
		const resetEmailChanged = normalizeForwarding(account.resetEmail) !== savedResetEmail;
		if (forwardingChanged && resetEmailChanged) {
			setMessage(
				locale === "pt-BR"
					? "Salve o e-mail de recuperação e o encaminhamento em etapas separadas (cada um exige confirmação)."
					: "Save the recovery email and the forwarding address separately (each requires verification).",
			);
			return;
		}
		if (forwardingChanged) setConfirmingForwarding(true);
		else if (resetEmailChanged) setConfirmingResetEmail(true);
		else void saveDetails();
	}

	async function saveDetails(stepUpToken?: string) {
		if (!account) return;
		setSaving(true);
		setMessage(null);
		try {
			await saveManagedAccount(account, stepUpToken);
			setSavedForwarding(normalizeForwarding(account.forwardingEmail));
			setSavedResetEmail(normalizeForwarding(account.resetEmail));
			setMessage(t("account.updated"));
		} catch (error) {
			setMessage(error instanceof Error ? error.message : t("account.updateFailed"));
		} finally {
			setSaving(false);
		}
	}

	async function uploadAvatar(file: File | undefined) {
		if (!file || !account) return;
		try {
			await uploadManagedAccountAvatar(account.id, file);
			setAccount({ ...account, hasAvatar: true });
			setAvatarVersion(Date.now());
		} catch (error) {
			setMessage(error instanceof Error ? error.message : t("account.avatarFailed"));
		}
	}

	if (!account) return <p className="text-sm text-neutral-500">{message ?? t("account.loadingAccount")}</p>;

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-2xl md:text-3xl font-medium text-neutral-900">{t("account.detailsTitle")}</h1>
				<p className="mt-2 text-sm text-neutral-500">{t("account.detailsDescription")}</p>
			</div>
			<section className="space-y-5 rounded-3xl bg-white p-6">
				{!account.editable && (
					<p className="rounded-2xl bg-neutral-50 p-4 text-sm text-neutral-500">
						{t("account.noPermission")}
					</p>
				)}
				<div className="flex items-center gap-4">
					<span className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-xl font-semibold text-blue-700">
						{account.name.charAt(0).toUpperCase()}
						{account.hasAvatar && (
							<ProgressiveAvatarImage src={getManagedAccountAvatarUrl(id, avatarVersion)} alt="" className="absolute inset-0 h-full w-full object-cover" />
						)}
					</span>
					{account.editable && (
						<Label className="cursor-pointer">
							<span className="inline-flex h-9 items-center gap-2 rounded-md border border-neutral-200 px-3 text-sm">
								<Upload className="h-4 w-4" />
								{t("account.changeAvatar")}
							</span>
							<Input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(event) => void uploadAvatar(event.target.files?.[0])} />
						</Label>
					)}
				</div>
				<div className="space-y-2">
					<Label htmlFor="account-email">{t("auth.email")}</Label>
					<Input id="account-email" value={account.email} readOnly className="bg-neutral-50 text-neutral-500" />
				</div>
				<div className="space-y-2">
					<Label htmlFor="account-name">{t("common.name")}</Label>
					<Input id="account-name" value={account.name} disabled={!account.editable} onChange={(event) => setAccount({ ...account, name: event.target.value })} />
				</div>
				<div className="space-y-2">
					<Label htmlFor="account-storage-quota">{locale === "pt-BR" ? "Armazenamento da conta" : "Account storage quota"}</Label>
					<Select
						id="account-storage-quota"
						value={String(normalizedQuotaSelectValue(account))}
						disabled={!account.editable || account.isPrimaryAdmin}
						onChange={(event) => setAccount({ ...account, storageQuotaBytes: Number(event.target.value) })}
						containerClassName="h-10 w-full bg-white px-0"
						className="px-3 text-sm"
					>
						{STORAGE_QUOTA_PRESETS.map((preset) => (
							<option key={preset.bytes} value={String(preset.bytes)}>
								{locale === "pt-BR" ? preset.labelPt : preset.labelEn}
							</option>
						))}
					</Select>
					<p className="text-xs leading-5 text-neutral-500">
						{account.isPrimaryAdmin
							? (locale === "pt-BR" ? "Administrador principal permanece com armazenamento ilimitado." : "Primary admin always has unlimited storage.")
							: (locale === "pt-BR" ? "Ao atingir 100%, novos uploads no Drive e envios com anexo são bloqueados, mantendo o recebimento de e-mails com alerta." : "At 100%, Drive uploads and outbound attachments are blocked while inbound email keeps arriving with a warning.")}
					</p>
				</div>
				<div className="space-y-2">
					<Label htmlFor="account-reset-email">{locale === "pt-BR" ? "E-mail de recuperação (opcional)" : "Recovery email (optional)"}</Label>
					<Input
						id="account-reset-email"
						type="email"
						value={account.resetEmail ?? ""}
						disabled={!account.editable}
						onChange={(event) => setAccount({ ...account, resetEmail: event.target.value || null })}
						placeholder="pessoal@gmail.com"
					/>
					<p className="text-xs leading-5 text-neutral-500">
						{locale === "pt-BR"
							? "Endereço externo que recebe o link de 'Esqueci a senha' caso o cliente perca o acesso."
							: "External address that receives password reset links if the user loses access."}
					</p>
				</div>
				{account.canForwardEmail && <div className="space-y-2">
					<Label htmlFor="forwarding-email">{t("account.forwardingOptional")}</Label>
					<Input
						id="forwarding-email"
						type="email"
						value={account.forwardingEmail ?? ""}
						disabled={!account.editable}
						onChange={(event) => setAccount({ ...account, forwardingEmail: event.target.value || null })}
						placeholder="destination@example.com"
					/>
					<p className="text-xs leading-5 text-neutral-500">
						{t("settings.forwarding.hint")}
					</p>
				</div>}
				<div className="flex items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
					<div className="space-y-1">
						<Label htmlFor="account-enabled" className="font-semibold text-neutral-900">{t("account.enabled")}</Label>
						<p id="account-enabled-description" className="text-xs leading-5 text-neutral-500">
							{account.isPrimaryAdmin ? t("account.primaryAlwaysEnabled") : t("account.allowSignIn")}
						</p>
					</div>
					<Switch
						id="account-enabled"
						aria-describedby="account-enabled-description"
						checked={!account.disabled}
						disabled={saving || !account.editable || account.isPrimaryAdmin}
						onCheckedChange={(enabled) => setAccount({ ...account, disabled: !enabled })}
					/>
				</div>
				{account.editable && (
					<Button onClick={onSave} disabled={saving || !account.name.trim()}>
						{saving ? t("common.saving") : t("account.saveDetails")}
					</Button>
				)}
			</section>
			<StepUpDialog
				open={confirmingForwarding}
				hasPassword={securityStatus?.passwordSet ?? true}
				hasPasskey={(securityStatus?.passkeys.length ?? 0) > 0}
				requireSecondFactor={securityStatus?.requireSecondFactor ?? false}
				totpEnabled={securityStatus?.totpEnabled ?? false}
				action="admin.forwarding_email"
				targetUserId={id}
				onOpenChange={setConfirmingForwarding}
				onAuthorized={async (token) => {
					await saveDetails(token);
					setConfirmingForwarding(false);
				}}
			/>
			<StepUpDialog
				open={confirmingResetEmail}
				hasPassword={securityStatus?.passwordSet ?? true}
				hasPasskey={(securityStatus?.passkeys.length ?? 0) > 0}
				requireSecondFactor={securityStatus?.requireSecondFactor ?? false}
				totpEnabled={securityStatus?.totpEnabled ?? false}
				action="admin.recovery_email"
				targetUserId={id}
				onOpenChange={setConfirmingResetEmail}
				onAuthorized={async (token) => {
					await saveDetails(token);
					setConfirmingResetEmail(false);
				}}
			/>
			{message && <p role="status" className="text-sm text-neutral-500">{message}</p>}
		</div>
	);
}
