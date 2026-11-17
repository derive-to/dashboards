import type { Box } from "../scene/types";

// Names beside dots: a dot stays where its values put it, and only its name moves. Each name
// tries eight spots around its dot, in a fixed order, and takes the first that is inside the
// plot, clear of every name already placed and clear of every dot. A name with no free spot is
// left out rather than drawn over something. The names are placed in the order given, so the
// caller says which matter most, and the same input always lands the same way.

/** A dot: its centre and its radius. */
export type Circle = { x: number; y: number; r: number };

/** A name wanted beside a dot: the dot, and the size of the name's box. */
export type WantedLabel = Circle & { width: number; height: number };

/** Where a name's text is set: `x` by its anchor, `y` at the middle of its box. */
export type PlacedLabel = { x: number; y: number; anchor: "start" | "middle" | "end" };

/** Room between a dot's edge and its name, and between two names. */
const GAP = 3;
const APART = 2;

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

/** The box of a placed name of a given size: the inverse of where its text was set. */
export function labelBox(placed: PlacedLabel, size: { width: number; height: number }): Box {
	const shift = { start: 0, middle: size.width / 2, end: size.width }[placed.anchor];
	return {
		x: placed.x - shift,
		y: placed.y - size.height / 2,
		width: size.width,
		height: size.height,
	};
}

const inside = (box: Box, bounds: Box) =>
	box.x >= bounds.x &&
	box.y >= bounds.y &&
	box.x + box.width <= bounds.x + bounds.width &&
	box.y + box.height <= bounds.y + bounds.height;

/** Whether two boxes share any area, with `pad` of room wanted between them. */
export const overlaps = (a: Box, b: Box, pad = 0) =>
	a.x < b.x + b.width + pad &&
	b.x < a.x + a.width + pad &&
	a.y < b.y + b.height + pad &&
	b.y < a.y + a.height + pad;

/** Whether a box covers any part of a circle: its nearest point is inside the circle. */
export function covers(box: Box, circle: Circle): boolean {
	const dx = circle.x - Math.max(box.x, Math.min(circle.x, box.x + box.width));
	const dy = circle.y - Math.max(box.y, Math.min(circle.y, box.y + box.height));
	return dx * dx + dy * dy < circle.r * circle.r;
}

/** What a name must keep clear of besides the other names: more dots, and boxes already taken. */
export type Obstacles = { points?: readonly Circle[]; taken?: readonly Box[] };

/**
 * A place for each name, in the order given, or nothing for a name with no free spot. Every
 * wanted name's dot is also a dot no name may cover.
 */
export function placeLabels(
	wanted: readonly WantedLabel[],
	bounds: Box,
	obstacles: Obstacles = {},
): (PlacedLabel | undefined)[] {
	const dots = [...wanted, ...(obstacles.points ?? [])];
	const placed: Box[] = [...(obstacles.taken ?? [])];
	const free = (box: Box) =>
		inside(box, bounds) &&
		!placed.some((other) => overlaps(box, other, APART)) &&
		!dots.some((dot) => covers(box, dot));
	const result: (PlacedLabel | undefined)[] = [];
	for (const label of wanted) {
		const spot = SPOTS.find((s) => free(boxAt(label, s)));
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
