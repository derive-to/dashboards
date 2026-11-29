import { POINTS_PER_COLUMN } from "../marks/budget";
import { arcCommands, ribbonCommands } from "../marks/ring";
import type { Box } from "../scene/types";
import { LINE } from "../theme";
import type { Piece, Ribbon } from "./ring-graph";
import { KNEE, type Named, REACH } from "./ring-names";

// How large a ring is drawn. Its names stand close round it, so how much room they take across
// turns on where each lands, which turns on the ring's size: the sizes are tried largest first,
// on fixed steps, down to one beside which every name surely fits. The steps are the same
// whatever the room's height, so a taller room that allows a larger ring than its width does
// settles on the same ring, and a chart asks for one height whatever height it is given. The
// amounts under the names are drawn only where they cost the ring little of its size. And a ring
// draws no more than the picture's pixels can show: past that, its smallest things fold.

/** How finely a ring's size is tried: two pixels a step. */
const STEP = 2;

/** How far past the ring a name alone reaches, up or down: its leader's knee and half its line. */
export const NAMED = KNEE + LINE.pair / 2;

/** How far past the ring a name reaches, up or down, with its amounts under it or alone. */
export const pastOf = (amounts: boolean) => (amounts ? REACH : NAMED);

/**
 * The least share of the ring's size it keeps when the names wear their amounts: past that, the
 * amounts give way, as a larger ring says more than the numbers its pointer and table say too.
 */
const KEEPS = 0.85;

/** The sizes to try, largest first, on the steps under the most, then the size that surely fits. */
export function sizesDown(most: number, sure: number): number[] {
	const top = Math.floor(most / STEP) * STEP;
	const steps = Math.max(0, Math.floor((top - sure) / STEP) + 1);
	const tried = Array.from({ length: steps }, (_v, i) => top - i * STEP);
	return [...tried.filter((side) => side > sure), sure];
}

/**
 * The most things a ring tries its sizes for, one by one. With more, its names fill their sides
 * from top to bottom wherever the ring stands, so the size beside which they surely fit is the
 * size it takes, and the picture is laid out once, not once a step.
 */
const SCANNED = 24;

/** The sizes to try for some things: each step for a few, the last alone for many. */
export const triedOf = (sizes: readonly number[], graph: { things: readonly unknown[] }) =>
	graph.things.length > SCANNED ? sizes.slice(-1) : sizes;

/** Whether every name stands inside a box, across. */
export const inside = (names: readonly Named[], content: Box): boolean =>
	names.every(
		({ box }) => box.x >= content.x - 0.01 && box.x + box.width <= content.x + content.width + 0.01,
	);

/** The layout to draw: the one with amounts where it keeps most of the size of the one without. */
export function withAmountsIf<L extends { size: number }>(
	full: L | undefined,
	bare: L | undefined,
): L | undefined {
	if (full === undefined || bare === undefined) return bare ?? full;
	return full.size >= KEEPS * bare.size ? full : bare;
}

/**
 * Whether a ring's marks keep to the picture's budget of points: each ribbon is written twice
 * (its hairline and its fill), each piece once, and each name's leader is three points.
 */
export function withinBudget(
	marks: { pieces: readonly Piece[]; ribbons: readonly Ribbon[]; names: readonly unknown[] },
	width: number,
): boolean {
	const ribbons = marks.ribbons.reduce((sum, r) => sum + ribbonCommands(r.source, r.target), 0);
	const pieces = marks.pieces.reduce((sum, piece) => sum + arcCommands(piece.arc), 0);
	return 2 * ribbons + pieces + 3 * marks.names.length <= POINTS_PER_COLUMN * Math.floor(width);
}
