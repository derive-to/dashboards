import type { Hover, HoverItem, HoverStop } from "./types";

// What a pointer finds: which stop (the nearest along x, along y, or in both, as the scene says
// its stops lie), and which of that stop's values. Every renderer asks these, so a pointer
// lands the same way everywhere. `nearestStop` is written with nothing but plain statements,
// so a page with no bundler can carry its source.

/** The stop nearest a point, by the scene's snap; nothing for a scene with no stops. */
export function nearestStop(hover: Hover, x: number, y: number): HoverStop | undefined {
	let best: HoverStop | undefined;
	let least = Number.POSITIVE_INFINITY;
	for (const stop of hover.stops) {
		const across = Math.abs(stop.x - x);
		const down = Math.abs(stop.y - y);
		const far = hover.snap === "x" ? across : hover.snap === "y" ? down : Math.hypot(across, down);
		if (far < least) {
			least = far;
			best = stop;
		}
	}
	return best;
}

/**
 * Of a stop's items, the one nearest a point: the value a click there means. Nothing when the
 * stop has none (a gap). Of two items equally near, the first.
 */
export function nearestItem(
	items: readonly HoverItem[],
	at: { x: number; y: number },
): HoverItem | undefined {
	const far = (item: HoverItem) => Math.hypot(item.x - at.x, item.y - at.y);
	const [first, ...rest] = items;
	return first === undefined
		? first
		: rest.reduce((best, item) => (far(item) < far(best) ? item : best), first);
}
