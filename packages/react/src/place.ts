import { useEffect, useRef } from "react";

/** A rectangle on the grid, in grid units. */
export type Box = { x: number; y: number; w: number; h: number };

export const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Where a box is drawn on the 12-column CSS grid. */
export const placeOf = (box: Box) => ({
	gridColumn: `${box.x + 1} / span ${box.w}`,
	gridRow: `${box.y + 1} / span ${box.h}`,
});

/** Brings an element into view when asked, without motion if the viewer asked for none. */
export function useBringIntoView(wanted: boolean) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const still =
			typeof globalThis.matchMedia === "function" &&
			globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (wanted)
			ref.current?.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
	}, [wanted]);
	return ref;
}
