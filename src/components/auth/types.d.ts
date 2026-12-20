import type { LucideIcon } from "@/components/icons";
import type { ReactNode, RefObject } from "react";

export type AuthShellStep = {
	label: string;
	active: boolean;
};

export type AuthShellProps = {
	icon: LucideIcon;
	title: string;
	description?: ReactNode;
	children: ReactNode;
	footer?: ReactNode;
	steps?: AuthShellStep[];
	/** Optional ref attached to the card <main> element for card-relative physics animations. */
	cardRef?: RefObject<HTMLElement | null>;
	/** Optional overlay rendered inside the card <main> container (e.g. falling password dots). */
	cardOverlay?: ReactNode;
	/** Smoothly fades and scales the card out when transitioning to the app on login success. */
	exiting?: boolean;
	/** Increment to trigger a crisp horizontal shake on the card (e.g. wrong password). */
	shakeKey?: number;
};
