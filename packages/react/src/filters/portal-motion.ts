import { type RefObject, useEffect, useLayoutEffect } from "react";
import { useDashboardMotion } from "../motion";

/** A layout effect in the browser; a plain effect on the server, where React warns of the other. */
export const useLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;
const scales = ["--dd-motion-normal-scale", "--dd-motion-fast-scale"] as const;

/** Body portals inherit page-wide CSS. Carry the opener's local preset overrides across the portal. */
export function usePortalMotion(
	open: boolean,
	anchor: RefObject<HTMLElement | null>,
	portal: RefObject<HTMLElement | null>,
) {
	const { mode } = useDashboardMotion();
	useLayout(() => {
		const from = anchor.current;
		const to = portal.current;
		if (!open || !from || !to) return;
		const origin = getComputedStyle(from);
		const page = getComputedStyle(to.ownerDocument.body);
		for (const token of scales) {
			const local = origin.getPropertyValue(token).trim();
			if (local === page.getPropertyValue(token).trim()) to.style.removeProperty(token);
			else to.style.setProperty(token, local || "initial");
		}
	}, [open, mode, anchor, portal]);
	return mode;
}
