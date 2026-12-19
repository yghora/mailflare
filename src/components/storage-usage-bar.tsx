"use client";

import { useCallback, useEffect, useState } from "react";

type StorageUsagePayload = {
	usedBytes: number;
	quotaBytes: number;
	unlimited?: boolean;
	percent: number;
	overQuota?: boolean;
	nearQuota?: boolean;
	breakdown: {
		emailsBytes: number;
		attachmentsBytes: number;
		driveBytes: number;
	};
};

function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
	const units = ["B", "KB", "MB", "GB", "TB"];
	let value = bytes;
	let unitIndex = 0;
	while (value >= 1024 && unitIndex < units.length - 1) {
		value /= 1024;
		unitIndex += 1;
	}
	const digits = unitIndex >= 3 ? (value >= 10 ? 1 : 2) : unitIndex === 2 ? (value >= 100 ? 0 : 1) : 0;
	return `${value.toFixed(digits).replace(".", ",")} ${units[unitIndex]}`;
}

export function StorageUsageBar({ className = "px-1" }: { className?: string }) {
	const [usage, setUsage] = useState<StorageUsagePayload | null>(null);

	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/storage/usage", { cache: "no-store" });
			if (!response.ok) return;
			const data = (await response.json()) as StorageUsagePayload;
			setUsage(data);
		} catch {
			// Ignore transient network errors; bar stays hidden until loaded.
		}
	}, []);

	useEffect(() => {
		void load();
		const onChanged = () => void load();
		window.addEventListener("mailflare:messages-changed", onChanged);
		return () => window.removeEventListener("mailflare:messages-changed", onChanged);
	}, [load]);

	if (!usage) return null;

	const isUnlimited = !!usage.unlimited || usage.quotaBytes <= 0;
	const isOverQuota = !isUnlimited && (!!usage.overQuota || usage.percent >= 100);
	const barWidth = isUnlimited ? 0 : usage.usedBytes > 0 ? Math.max(2, Math.min(100, usage.percent)) : 0;
	const barTone = isOverQuota || usage.percent >= 95
		? "bg-red-600"
		: usage.percent >= 80
			? "bg-amber-500"
			: "bg-primary";

	const tooltip = [
		`E-mails (D1): ${formatBytes(usage.breakdown.emailsBytes)}`,
		`Anexos (R2): ${formatBytes(usage.breakdown.attachmentsBytes)}`,
		`Drive (R2): ${formatBytes(usage.breakdown.driveBytes)}`,
	].join(" · ");

	return (
		<div className={`${className} py-1.5 space-y-1.5`} title={tooltip}>
			{!isUnlimited && (
				<div
					className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200/80"
					role="progressbar"
					aria-label="Uso de armazenamento"
					aria-valuenow={usage.percent}
					aria-valuemin={0}
					aria-valuemax={100}
				>
					<div
						className={`h-full rounded-full transition-[width] duration-300 ${barTone}`}
						style={{ width: `${barWidth}%` }}
					/>
				</div>
			)}
			<p className="text-[11px] leading-4 text-neutral-500">
				<span className="font-medium text-neutral-700">{formatBytes(usage.usedBytes)}</span>
				{isUnlimited ? (
					<span> usados · Ilimitado</span>
				) : (
					<>
						{" de "}
						{formatBytes(usage.quotaBytes)}
						{" usados "}
						<span className="text-neutral-400">
							({usage.percent.toFixed(usage.percent < 1 && usage.percent > 0 ? 1 : 0).replace(".", ",")}%)
						</span>
					</>
				)}
			</p>
			{isOverQuota && (
				<p role="alert" className="text-[11px] font-medium leading-4 text-red-600">
					Espaço cheio — uploads e envio de anexos bloqueados. Você continua recebendo e-mails.
				</p>
			)}
		</div>
	);
}
