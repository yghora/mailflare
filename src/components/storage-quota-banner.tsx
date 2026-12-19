"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "@/components/icons";

type UsageState = {
	usedBytes: number;
	quotaBytes: number;
	unlimited?: boolean;
	overQuota?: boolean;
};

function formatGb(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
	const gb = bytes / (1024 * 1024 * 1024);
	if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 1 : 2).replace(".", ",")} GB`;
	const mb = bytes / (1024 * 1024);
	return `${mb.toFixed(mb >= 100 ? 0 : 1).replace(".", ",")} MB`;
}

/**
 * Persistent top alert banner shown whenever a client's storage hits 100%.
 * Receiving emails remains active; Drive uploads and email attachments are blocked.
 */
export function StorageQuotaBanner() {
	const [usage, setUsage] = useState<UsageState | null>(null);

	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/storage/usage", { cache: "no-store" });
			if (!response.ok) return;
			const data = (await response.json()) as UsageState;
			setUsage(data);
		} catch {
			// Ignore transient network errors.
		}
	}, []);

	useEffect(() => {
		void load();
		const onChanged = () => void load();
		window.addEventListener("mailflare:messages-changed", onChanged);
		return () => window.removeEventListener("mailflare:messages-changed", onChanged);
	}, [load]);

	if (!usage || usage.unlimited || !usage.overQuota) return null;

	return (
		<div
			role="alert"
			className="mx-3 mb-2 flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
		>
			<AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
			<p className="leading-relaxed">
				<strong>Armazenamento cheio ({formatGb(usage.usedBytes)} de {formatGb(usage.quotaBytes)}).</strong>{" "}
				Novos uploads no Drive e envios de e-mail com anexo estão bloqueados. Você continua recebendo e-mails normalmente — libere espaço na lixeira/anexos ou solicite aumento de plano.
			</p>
		</div>
	);
}
