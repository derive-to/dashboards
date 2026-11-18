import type { Box } from "../scene/types";
import { type Circle, firstFree } from "./boxes";

// Names beside dots: a dot stays where its values put it, and only its name moves. Each name
// tries eight spots around its dot, in a fixed order, and takes the first that is inside the
// plot, clear of every name already placed and clear of every dot. A name with no free spot is
// left out rather than drawn over something. The names are placed in the order given, so the
// caller says which matter most, and the same input always lands the same way.

/** A name wanted beside a dot: the dot, and the size of the name's box. */
export type WantedLabel = Circle & { width: number; height: number };

/** Where a name's text is set: `x` by its anchor, `y` at the middle of its box. */
export type PlacedLabel = { x: number; y: number; anchor: "start" | "middle" | "end" };

/**
 * Room between a dot's edge and its name: three pixels, clear of the ring round the dot and
 * near enough that the name reads as that dot's.
 */
const GAP = 3;

/** Where a spot puts the box: its side across (-1 left, 0 centred, 1 right) and up and down. */
type Spot = { across: -1 | 0 | 1; down: -1 | 0 | 1 };

/** Right, left, above, below, then the four corners. */
const SPOTS: readonly Spot[] = [
	{ across: 1, down: 0 },
	{ across: -1, down: 0 },
	{ across: 0, down: -1 },
	{ across: 0, down: 1 },
	{ across: 1, down: -1 },
	{ across: -1, down: -1 },
	{ across: 1, down: 1 },
	{ across: -1, down: 1 },
];

/** Where a name's text is set in its box: at its left edge right of the dot, and so on. */
function setAt(box: Box, across: Spot["across"]): Pick<PlacedLabel, "x" | "anchor"> {
	if (across > 0) return { x: box.x, anchor: "start" };
	if (across < 0) return { x: box.x + box.width, anchor: "end" };
	return { x: box.x + box.width / 2, anchor: "middle" };
}

/** The box a name takes at one spot around its dot. */
function boxAt(label: WantedLabel, spot: Spot): Box {
	// Off a corner the box's own corner is set back to the dot's diagonal, so it hugs the dot.
	const corner = spot.across !== 0 && spot.down !== 0;
	const reach = corner ? label.r * Math.SQRT1_2 + GAP : label.r + GAP;
	const x =
		spot.across === 0
			? label.x - label.width / 2
			: spot.across > 0
				? label.x + reach
				: label.x - reach - label.width;
	const y =
		spot.down === 0
			? label.y - label.height / 2
			: spot.down > 0
				? label.y + reach
				: label.y - reach - label.height;
	return { x, y, width: label.width, height: label.height };
}

/** What a name must keep clear of besides the other names: more dots, and boxes already taken. */
export type Obstacles = { dots?: readonly Circle[]; taken?: readonly Box[] };

/** How far a box is from a dot's edge; nothing when they touch. */
function apart(box: Box, dot: Circle): number {
	const across = Math.max(box.x - dot.x, 0, dot.x - (box.x + box.width));
	const down = Math.max(box.y - dot.y, 0, dot.y - (box.y + box.height));
	return Math.max(0, Math.hypot(across, down) - dot.r);
}

/** Whether a name's box reads as its own dot's: no other dot is nearer to it. */
const itsOwn = (box: Box, dot: Circle, dots: readonly Circle[]) =>
	dots.every((other) => apart(box, other) >= apart(box, dot));

/**
 * A place for each name, in the order given, or nothing for a name with no free spot. Every
 * wanted name's dot is also a dot no name may cover, and a name is never set nearer another
 * dot than its own.
 */
export function placeLabels(
	wanted: readonly WantedLabel[],
	bounds: Box,
	obstacles: Obstacles = {},
): (PlacedLabel | undefined)[] {
	const dots = [...wanted, ...(obstacles.dots ?? [])];
	const placed: Box[] = [...(obstacles.taken ?? [])];
	const result: (PlacedLabel | undefined)[] = [];
	for (const label of wanted) {
		const spots = SPOTS.filter((s) => itsOwn(boxAt(label, s), label, dots));
		const spot = firstFree(spots, (s) => boxAt(label, s), { bounds, taken: placed, dots });
		const box = spot === undefined ? undefined : boxAt(label, spot);
		if (box !== undefined) placed.push(box);
		result.push(
			spot === undefined || box === undefined
				? undefined
				: { ...setAt(box, spot.across), y: box.y + box.height / 2 },
		);
	}
	return result;
}
