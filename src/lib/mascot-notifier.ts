import type { NewMessageEvent } from "@/hooks/message-realtime-types";

export type MascotNotifyMode = "all" | "vip";
export type MascotCharacter = "dog" | "cat";

export interface MascotNotifierSettings {
	enabled: boolean;
	soundEnabled: boolean;
	character: MascotCharacter;
	mode: MascotNotifyMode;
	vipContacts: string[];
}

export const MASCOT_SETTINGS_STORAGE_KEY = "overmail:mascot-notifier-settings";
export const MASCOT_SETTINGS_CHANGED_EVENT = "overmail:mascot-settings-changed";
export const MASCOT_TEST_NOTIFICATION_EVENT = "overmail:test-mascot-notification";

export const DEFAULT_MASCOT_SETTINGS: MascotNotifierSettings = {
	enabled: true,
	soundEnabled: true,
	character: "dog",
	mode: "all",
	vipContacts: [],
};

export function normalizeVipEntry(raw: string): string {
	return raw.trim().toLowerCase();
}

export function getMascotNotifierSettings(): MascotNotifierSettings {
	if (typeof window === "undefined") return DEFAULT_MASCOT_SETTINGS;
	try {
		const raw = window.localStorage.getItem(MASCOT_SETTINGS_STORAGE_KEY);
		if (!raw) return DEFAULT_MASCOT_SETTINGS;
		const parsed = JSON.parse(raw) as Partial<MascotNotifierSettings>;
		return {
			enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_MASCOT_SETTINGS.enabled,
			soundEnabled: typeof parsed.soundEnabled === "boolean" ? parsed.soundEnabled : DEFAULT_MASCOT_SETTINGS.soundEnabled,
			character: parsed.character === "cat" ? "cat" : "dog",
			mode: parsed.mode === "vip" ? "vip" : "all",
			vipContacts: Array.isArray(parsed.vipContacts)
				? parsed.vipContacts
						.filter((item): item is string => typeof item === "string")
						.map(normalizeVipEntry)
						.filter(Boolean)
				: [],
		};
	} catch {
		return DEFAULT_MASCOT_SETTINGS;
	}
}

export function saveMascotNotifierSettings(next: MascotNotifierSettings): void {
	if (typeof window === "undefined") return;
	const clean: MascotNotifierSettings = {
		enabled: next.enabled,
		soundEnabled: next.soundEnabled,
		character: next.character === "cat" ? "cat" : "dog",
		mode: next.mode === "vip" ? "vip" : "all",
		vipContacts: Array.from(new Set(next.vipContacts.map(normalizeVipEntry).filter(Boolean))),
	};
	window.localStorage.setItem(MASCOT_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
	window.dispatchEvent(new CustomEvent(MASCOT_SETTINGS_CHANGED_EVENT, { detail: clean }));
}

export function matchesVipContact(fromAddress: string, vipContacts: string[]): boolean {
	const sender = fromAddress.trim().toLowerCase();
	if (!sender) return false;
	const atIndex = sender.lastIndexOf("@");
	const senderDomain = atIndex >= 0 ? sender.slice(atIndex + 1) : "";

	return vipContacts.some((entry) => {
		const normalized = normalizeVipEntry(entry);
		if (!normalized) return false;
		if (normalized.startsWith("@")) {
			return sender.endsWith(normalized) || senderDomain === normalized.slice(1);
		}
		if (normalized.includes("@")) {
			return sender === normalized;
		}
		return senderDomain === normalized || senderDomain.endsWith(`.${normalized}`);
	});
}

export function isMascotTestMessageId(messageId: string): boolean {
	return (
		messageId === "__mascot_test__" ||
		messageId.startsWith("__mascot_test_vip__") ||
		messageId.startsWith("__mascot_test_common__")
	);
}

export function isVipNotificationEvent(
	event: NewMessageEvent,
	settings: MascotNotifierSettings = getMascotNotifierSettings(),
): boolean {
	if (event.messageId === "__mascot_test__" || event.messageId.startsWith("__mascot_test_vip__")) {
		return true;
	}
	if (event.messageId.startsWith("__mascot_test_common__")) {
		return false;
	}
	return matchesVipContact(event.from, settings.vipContacts);
}

export function shouldShowMascotForEvent(
	event: NewMessageEvent,
	settings: MascotNotifierSettings = getMascotNotifierSettings(),
): boolean {
	if (!settings.enabled) return false;
	if (isMascotTestMessageId(event.messageId)) return true;
	if (settings.mode === "all") return true;
	return matchesVipContact(event.from, settings.vipContacts);
}

let testNotificationSeq = 0;

export function triggerMascotTestNotification(sampleFrom?: string): void {
	if (typeof window === "undefined") return;
	const settings = getMascotNotifierSettings();
	const prefix = settings.character === "cat" ? "Miau!" : "Au!";
	testNotificationSeq += 1;

	// In VIP-only mode always simulate VIP; in "all" mode alternate VIP (odd) and common email (even)
	// so the user can test both the Festa VIP and the non-repeating random common entrances!
	const simulateVip = settings.mode === "vip" || testNotificationSeq % 2 === 1;
	const event: NewMessageEvent = {
		type: "new_message",
		messageId: `${simulateVip ? "__mascot_test_vip__" : "__mascot_test_common__"}:${testNotificationSeq}`,
		mailboxId: "preview",
		from: simulateVip ? sampleFrom || "vip@overmidia.com" : "contato@exemplo.com",
		fromName: simulateVip ? "Cliente VIP" : "Novo Contato",
		subject: simulateVip
			? `${prefix} E-mail VIP importante chegou no Overmail!`
			: `${prefix} Nova mensagem recebida no Overmail!`,
	};
	window.dispatchEvent(new CustomEvent<NewMessageEvent>(MASCOT_TEST_NOTIFICATION_EVENT, { detail: event }));
}

/**
 * Synthesizes a cute, soft two-chirp Maltese puppy bark ("au! au!") using Web Audio API.
 */
export function playMalteseBarkSound(): void {
	if (typeof window === "undefined") return;
	const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!AudioCtx) return;

	try {
		const ctx = new AudioCtx();
		const now = ctx.currentTime;

		const playChirp = (startTime: number, peakFreq: number, endFreq: number, duration: number) => {
			const osc = ctx.createOscillator();
			const subOsc = ctx.createOscillator();
			const filter = ctx.createBiquadFilter();
			const gain = ctx.createGain();

			osc.type = "triangle";
			subOsc.type = "sine";

			osc.frequency.setValueAtTime(peakFreq * 0.72, startTime);
			osc.frequency.exponentialRampToValueAtTime(peakFreq, startTime + duration * 0.28);
			osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);

			subOsc.frequency.setValueAtTime(peakFreq * 0.36, startTime);
			subOsc.frequency.exponentialRampToValueAtTime(peakFreq * 0.5, startTime + duration * 0.28);
			subOsc.frequency.exponentialRampToValueAtTime(endFreq * 0.5, startTime + duration);

			filter.type = "bandpass";
			filter.frequency.setValueAtTime(980, startTime);
			filter.Q.setValueAtTime(1.4, startTime);

			gain.gain.setValueAtTime(0.001, startTime);
			gain.gain.exponentialRampToValueAtTime(0.18, startTime + 0.022);
			gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

			osc.connect(filter);
			subOsc.connect(filter);
			filter.connect(gain);
			gain.connect(ctx.destination);

			osc.start(startTime);
			subOsc.start(startTime);
			osc.stop(startTime + duration + 0.02);
			subOsc.stop(startTime + duration + 0.02);
		};

		playChirp(now + 0.03, 620, 390, 0.12);
		playChirp(now + 0.21, 700, 430, 0.14);

		window.setTimeout(() => {
			void ctx.close().catch(() => {});
		}, 650);
	} catch {
		// Ignore autoplay restrictions
	}
}

/**
 * Synthesizes a cute, soft rising-then-falling cat meow ("miau!") using Web Audio API.
 */
export function playCatMeowSound(): void {
	if (typeof window === "undefined") return;
	const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!AudioCtx) return;

	try {
		const ctx = new AudioCtx();
		const now = ctx.currentTime;

		const osc = ctx.createOscillator();
		const harmonic = ctx.createOscillator();
		const filter = ctx.createBiquadFilter();
		const gain = ctx.createGain();

		osc.type = "triangle";
		harmonic.type = "sine";

		// Gentle melodic meow contour: rise to peak then glide down
		osc.frequency.setValueAtTime(520, now + 0.02);
		osc.frequency.exponentialRampToValueAtTime(860, now + 0.16);
		osc.frequency.exponentialRampToValueAtTime(490, now + 0.42);

		harmonic.frequency.setValueAtTime(1040, now + 0.02);
		harmonic.frequency.exponentialRampToValueAtTime(1720, now + 0.16);
		harmonic.frequency.exponentialRampToValueAtTime(980, now + 0.42);

		filter.type = "bandpass";
		filter.frequency.setValueAtTime(1250, now + 0.02);
		filter.frequency.exponentialRampToValueAtTime(1600, now + 0.16);
		filter.frequency.exponentialRampToValueAtTime(900, now + 0.42);
		filter.Q.setValueAtTime(2.0, now);

		gain.gain.setValueAtTime(0.001, now + 0.02);
		gain.gain.exponentialRampToValueAtTime(0.15, now + 0.1);
		gain.gain.exponentialRampToValueAtTime(0.11, now + 0.28);
		gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);

		osc.connect(filter);
		harmonic.connect(filter);
		filter.connect(gain);
		gain.connect(ctx.destination);

		osc.start(now + 0.02);
		harmonic.start(now + 0.02);
		osc.stop(now + 0.46);
		harmonic.stop(now + 0.46);

		window.setTimeout(() => {
			void ctx.close().catch(() => {});
		}, 650);
	} catch {
		// Ignore autoplay restrictions
	}
}

export function playMascotSound(character: MascotCharacter): void {
	if (character === "cat") {
		playCatMeowSound();
	} else {
		playMalteseBarkSound();
	}
}
