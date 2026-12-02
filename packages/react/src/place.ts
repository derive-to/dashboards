import { type CSSProperties, useEffect, useRef } from "react";

import { prefersStill, useDashboardMotion } from "./motion";

/** A rectangle on the grid, in grid units. */
export type Box = { x: number; y: number; w: number; h: number };

export const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where a box is drawn on the 12-column CSS grid, as variables the theme places it by: a rule
 * (the one-column phone layout, or a host's own) can then place it otherwise, which an inline
 * grid position would always beat. The rows it spans are said alone too, for a rule that
 * sizes it by them.
 */
export const placeOf = (box: Box): CSSProperties & Record<`--dd-at-${string}`, string> => ({
	"--dd-at-column": `${String(box.x + 1)} / span ${String(box.w)}`,
	"--dd-at-row": `${String(box.y + 1)} / span ${String(box.h)}`,
	"--dd-at-rows": String(box.h),
});

/** Brings an element into view when asked, without motion if the viewer asked for none. */
export function useBringIntoView(wanted: boolean) {
	const ref = useRef<HTMLDivElement>(null);
	const { mode } = useDashboardMotion();
	const latest = useRef(mode);
	latest.current = mode;
	useEffect(() => {
		const still = latest.current !== "normal" || prefersStill();
		if (wanted)
			ref.current?.scrollIntoView?.({ block: "nearest", behavior: still ? "instant" : "smooth" });
	}, [wanted]);
	return ref;
}
