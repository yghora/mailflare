"use client";

import { useEffect, useState } from "react";
import { SettingRow } from "@/design-system";
import { Switch } from "@/components/ui/switch";
import { X } from "@/components/icons";
import { OverMailMascotPlayer } from "@/components/mascot/overmail-mascot-player";
import {
	getMascotNotifierSettings,
	MASCOT_SETTINGS_CHANGED_EVENT,
	normalizeVipEntry,
	saveMascotNotifierSettings,
	triggerMascotTestNotification,
	type MascotCharacter,
	type MascotNotifierSettings,
} from "@/lib/mascot-notifier";

export function MascotNotificationSettings() {
	const [settings, setSettings] = useState<MascotNotifierSettings>(() => getMascotNotifierSettings());
	const [vipInput, setVipInput] = useState("");
	const [assetSource, setAssetSource] = useState<"rive" | "png" | "svg">("png");
	const [previewPetTick, setPreviewPetTick] = useState(0);
	const [previewHovered, setPreviewHovered] = useState(false);

	useEffect(() => {
		const refresh = () => setSettings(getMascotNotifierSettings());
		refresh();
		window.addEventListener("storage", refresh);
		window.addEventListener(MASCOT_SETTINGS_CHANGED_EVENT, refresh);
		return () => {
			window.removeEventListener("storage", refresh);
			window.removeEventListener(MASCOT_SETTINGS_CHANGED_EVENT, refresh);
		};
	}, []);

	function updateSettings(patch: Partial<MascotNotifierSettings>) {
		const next: MascotNotifierSettings = { ...settings, ...patch };
		setSettings(next);
		saveMascotNotifierSettings(next);
	}

	function handleAddVip(e: React.FormEvent) {
		e.preventDefault();
		const normalized = normalizeVipEntry(vipInput);
		if (!normalized) return;
		if (!settings.vipContacts.includes(normalized)) {
			updateSettings({ vipContacts: [...settings.vipContacts, normalized] });
		}
		setVipInput("");
	}

	function handleRemoveVip(entry: string) {
		updateSettings({
			vipContacts: settings.vipContacts.filter((item) => item !== entry),
		});
	}

	const isCat = settings.character === "cat";
	const testButtonLabel = isCat ? "Testar miadinho" : "Testar latidinho";

	return (
		<div className="mt-4 space-y-1">
			{/* Preview header card */}
			<div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface-subtle p-4">
				<div className="flex items-center gap-3.5">
					<button
						type="button"
						onClick={() => setPreviewPetTick((prev) => prev + 1)}
						onMouseEnter={() => setPreviewHovered(true)}
						onMouseLeave={() => setPreviewHovered(false)}
						title="Clique para fazer carinho no mascote!"
						className="flex h-20 w-20 shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-surface p-1 shadow-xs ring-1 ring-line transition-transform hover:scale-105 active:scale-95"
					>
						<OverMailMascotPlayer
							character={settings.character}
							mode="preview"
							triggerCount={previewPetTick}
							hovered={previewHovered}
							className="h-18 w-18"
							onSourceResolved={setAssetSource}
						/>
					</button>
					<div>
						<div className="flex flex-wrap items-center gap-2">
							<h3 className="text-sm font-semibold text-fg">
								Mascote OverMail
							</h3>
							<span
								className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
									assetSource === "rive"
										? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
										: "bg-[#E51923]/15 text-[#E51923]"
								}`}
							>
								{assetSource === "rive" ? "Rive animado" : "Pronto para Rive (.riv)"}
							</span>
						</div>
						<p className="mt-0.5 text-xs text-fg-secondary">
							{assetSource === "rive"
								? "Seu mascote animado aparece no canto inferior direito quando chega um novo e-mail. Clique nele para interagir!"
								: "Aparece no canto inferior direito avisando quando chega e-mail."}
						</p>
					</div>
				</div>
				<button
					type="button"
					onClick={() => triggerMascotTestNotification(settings.vipContacts[0])}
					className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#E51923] px-3.5 py-2 text-xs font-semibold text-white shadow-[0_3px_0_#a31018] transition-all hover:bg-[#cf161f] active:translate-y-0.5 active:shadow-[0_1px_0_#a31018]"
				>
					{testButtonLabel}
				</button>
			</div>

			<SettingRow
				label="Escolher mascote"
				description="Alterne entre a cachorrinha Maltês e o gatinho do OverMail."
			>
				<div className="inline-flex rounded-lg border border-line bg-surface-subtle p-0.5">
					{(
						[
							{ id: "dog", label: "Cachorrinha" },
							{ id: "cat", label: "Gatinho" },
						] as { id: MascotCharacter; label: string }[]
					).map((option) => (
						<button
							key={option.id}
							type="button"
							disabled={!settings.enabled}
							onClick={() => updateSettings({ character: option.id })}
							className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
								settings.character === option.id
									? "bg-[#E51923] text-white shadow-2xs"
									: "text-fg-secondary hover:text-fg"
							}`}
						>
							{option.label}
						</button>
					))}
				</div>
			</SettingRow>

			<SettingRow
				label="Ativar mascote animado"
				description="Mostra o mascote escolhido no canto inferior direito acima da barra de tarefas."
			>
				<Switch
					checked={settings.enabled}
					onCheckedChange={(enabled) => updateSettings({ enabled })}
					aria-label="Ativar mascote animado"
				/>
			</SettingRow>

			<SettingRow
				label={isCat ? "Som de miadinho" : "Som de latidinho"}
				description={
					isCat
						? "Toca um miadinho suave quando o gatinho anunciar um novo e-mail."
						: "Toca um latidinho suave quando a cachorrinha anunciar um novo e-mail."
				}
			>
				<Switch
					checked={settings.soundEnabled}
					disabled={!settings.enabled}
					onCheckedChange={(soundEnabled) => updateSettings({ soundEnabled })}
					aria-label="Som do mascote"
				/>
			</SettingRow>

			<SettingRow
				label="Quem dispara o mascote"
				description="Escolha se o mascote avisa todos os e-mails ou apenas contatos e domínios VIP."
			>
				<div className="inline-flex rounded-lg border border-line bg-surface-subtle p-0.5">
					<button
						type="button"
						disabled={!settings.enabled}
						onClick={() => updateSettings({ mode: "all" })}
						className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
							settings.mode === "all"
								? "bg-surface text-fg shadow-2xs ring-1 ring-line"
								: "text-fg-secondary hover:text-fg"
						}`}
					>
						Todos os e-mails
					</button>
					<button
						type="button"
						disabled={!settings.enabled}
						onClick={() => updateSettings({ mode: "vip" })}
						className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
							settings.mode === "vip"
								? "bg-[#E51923] text-white shadow-2xs"
								: "text-fg-secondary hover:text-fg"
						}`}
					>
						Somente VIPs
					</button>
				</div>
			</SettingRow>

			{settings.enabled && settings.mode === "vip" && (
				<div className="rounded-xl border border-line bg-surface-subtle p-4">
					<p className="text-xs font-medium text-fg">
						Contatos ou domínios VIP
					</p>
					<p className="mt-0.5 text-xs text-fg-secondary">
						Adicione um e-mail completo (ex.: <code className="font-mono">cliente@empresa.com</code>) ou um domínio inteiro (ex.: <code className="font-mono">@cliente.com</code>).
					</p>
					<form onSubmit={handleAddVip} className="mt-3 flex gap-2">
						<input
							type="text"
							value={vipInput}
							onChange={(e) => setVipInput(e.target.value)}
							placeholder="cliente@empresa.com ou @empresa.com"
							className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-fg placeholder:text-fg-muted focus:border-[#E51923] focus:outline-none"
						/>
						<button
							type="submit"
							className="cursor-pointer rounded-lg bg-[#E51923] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#cf161f]"
						>
							Adicionar
						</button>
					</form>

					{settings.vipContacts.length > 0 ? (
						<div className="mt-3 flex flex-wrap gap-1.5">
							{settings.vipContacts.map((entry) => (
								<span
									key={entry}
									className="inline-flex items-center gap-1.5 rounded-full border border-[#E51923]/30 bg-[#E51923]/10 px-2.5 py-1 text-xs font-medium text-[#E51923]"
								>
									{entry}
									<button
										type="button"
										onClick={() => handleRemoveVip(entry)}
										className="cursor-pointer rounded-full p-0.5 hover:bg-[#E51923]/20"
										aria-label={`Remover ${entry}`}
									>
										<X className="h-3 w-3" />
									</button>
								</span>
							))}
						</div>
					) : (
						<p className="mt-2.5 text-xs italic text-fg-muted">
							Nenhum contato VIP adicionado ainda — adicione pelo menos um para o mascote avisar.
						</p>
					)}
				</div>
			)}
		</div>
	);
}
