"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

type TurnstileWindow = Window & {
	turnstile?: {
		render: (
			container: HTMLElement,
			options: {
				sitekey: string;
				theme?: "light" | "dark" | "auto";
				size?: "normal" | "compact" | "flexible";
				appearance?: "always" | "execute" | "interaction-only";
				callback: (token: string) => void;
				"expired-callback": () => void;
				"error-callback": () => void;
			},
		) => string;
		reset: (widgetId?: string) => void;
		remove: (widgetId?: string) => void;
	};
};

// Public Turnstile Site Key for Overmail (canonical host: overmail.overmidia.com).
// Note: Site keys are public; TURNSTILE_SECRET_KEY remains exclusively in Cloudflare Worker Secrets.
const DEFAULT_OVERMAIL_SITE_KEY = "0x4AAAAAAG3n3pN6ohMOq7Ro";

function resolveSiteKey(): string | null {
	const envKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
	if (envKey) return envKey;
	if (typeof window !== "undefined") {
		const host = window.location.hostname.toLowerCase();
		if (host === "localhost" || host === "127.0.0.1") return null;
	}
	return DEFAULT_OVERMAIL_SITE_KEY;
}

function loadTurnstileScript(): Promise<void> {
	const existing = document.querySelector<HTMLScriptElement>("script[data-turnstile]");
	if (existing) {
		return existing.dataset.loaded === "true"
			? Promise.resolve()
			: new Promise((resolve, reject) => {
				existing.addEventListener("load", () => resolve(), { once: true });
				existing.addEventListener("error", () => reject(new Error("Turnstile failed to load")), { once: true });
			});
	}

	return new Promise((resolve, reject) => {
		const script = document.createElement("script");
		script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
		script.async = true;
		script.defer = true;
		script.dataset.turnstile = "true";
		script.addEventListener("load", () => {
			script.dataset.loaded = "true";
			resolve();
		});
		script.addEventListener("error", () => {
			// Leave no dead script behind, or later mounts would wait on it forever.
			script.remove();
			reject(new Error("Turnstile failed to load"));
		});
		document.head.appendChild(script);
	});
}

export function TurnstileField({
	name = "turnstileToken",
	resetSignal,
}: {
	name?: string;
	resetSignal?: number;
}) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const widgetId = useRef<string | undefined>(undefined);
	const [token, setToken] = useState("");
	const [siteKey, setSiteKey] = useState<string | null>(null);

	useEffect(() => {
		setSiteKey(resolveSiteKey());
	}, []);

	useEffect(() => {
		if (!siteKey || !containerRef.current) return;
		let cancelled = false;

		void loadTurnstileScript()
			.then(() => {
				if (cancelled || !containerRef.current) return;
				const turnstile = (window as TurnstileWindow).turnstile;
				if (!turnstile || widgetId.current) return;
				widgetId.current = turnstile.render(containerRef.current, {
					sitekey: siteKey,
					theme: "auto",
					size: "flexible",
					appearance: "interaction-only",
					callback: setToken,
					"expired-callback": () => setToken(""),
					"error-callback": () => setToken(""),
				});
			})
			.catch(() => {
				// The widget stays empty; a later mount retries the load.
			});

		return () => {
			cancelled = true;
			const turnstile = (window as TurnstileWindow).turnstile;
			if (turnstile && widgetId.current) turnstile.remove(widgetId.current);
			widgetId.current = undefined;
		};
	}, [siteKey]);

	useEffect(() => {
		if (!resetSignal || !widgetId.current) return;
		(window as TurnstileWindow).turnstile?.reset(widgetId.current);
		setToken("");
	}, [resetSignal]);

	if (!siteKey) return null;

	return (
		<div className="-my-2 w-full">
			<div ref={containerRef} className="w-full" />
			<Input type="hidden" name={name} value={token} />
		</div>
	);
}
