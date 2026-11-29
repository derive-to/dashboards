import type { Env } from "../data/types";
import { dodge } from "../layout/dodge";
import type { Point } from "../marks/ring";
import type { Box } from "../scene/types";
import { LINE, SPACE, TEXT } from "../theme";

// The names beside a ring. Each is set level, in a column outside the ring's own box (right of
// what is on the right, left of what is on the left), so a name is never bent along a curve and
// never lies over a ribbon. A name wants to stand level with its piece; where two would collide
// they are pushed apart, each as little as it can be (`dodge`), keeping their order. A hairline
// ties each to its piece: straight out from the piece's edge, then across to its name. Under a
// name, or after it on its line, a quieter text may say an amount, for every name or for none.

/** How far out from its piece a leader runs before it turns for its name. */
export const KNEE = 6;

/** The room between a ring's edge and the names beside it: a leader's knee, and the gap kept between a mark and its number. */
export const BESIDE = KNEE + SPACE.value;

/** The room left between the end of a leader and the name it runs to. */
const CLEAR = 3;

/** The room between two names that each have a line under them, so each name reads with its own. */
const BETWEEN = 3;

/** A name to set beside a ring: whose it is, where its leader leaves its piece and which way is out, and its words. */
export type Label = {
	key: string;
	side: "left" | "right";
	/** A point on its piece's outer edge, and the way straight out from there, one pixel long. */
	from: Point;
	out: Point;
	/** Its name, cut to its column where it had to be, with the whole of it then. */
	name: { text: string; full?: string };
	/** A quieter text after its name, on its line. */
	beside?: string | undefined;
	/** A quieter line under its name. */
	under?: string | undefined;
};

/** A name as set: where its text starts or ends, the middle of its name's line, its box, and its leader. */
export type Named = Label & { x: number; y: number; box: Box; leader: readonly Point[] };

/** Where the names go: where the left column's texts end and the right column's start, and the room down. */
export type Columns = { left: number; right: number; top: number; bottom: number };

/** How tall a name is with what is under it. */
const heightOf = (label: Pick<Label, "under">) =>
	LINE.pair + (label.under === undefined ? 0 : LINE.tick);

/** The room kept between two names of a column. */
const gapOf = (labels: readonly Pick<Label, "under">[]) =>
	labels.some((label) => label.under !== undefined) ? BETWEEN : 0;

/** How wide a name is with what is after it and under it. */
export function widthOf(label: Pick<Label, "name" | "beside" | "under">, env: Env): number {
	const line =
		env.measure(label.name.text, TEXT.name) +
		(label.beside === undefined ? 0 : env.measure(label.beside, TEXT.name));
	return Math.max(line, label.under === undefined ? 0 : env.measure(label.under, TEXT.tick));
}

/** Whether every name of each column has a place down it, none over another. */
export function namesFit(
	labels: readonly Pick<Label, "side" | "under">[],
	at: Pick<Columns, "top" | "bottom">,
): boolean {
	const gap = gapOf(labels);
	return (["left", "right"] as const).every((side) => {
		const own = labels.filter((label) => label.side === side);
		const tall = own.reduce((sum, label) => sum + heightOf(label), 0);
		return tall + gap * Math.max(0, own.length - 1) <= at.bottom - at.top;
	});
}

/** The names of one column, set: each as near level with its piece as the others leave it room. */
function columnOf(own: readonly Label[], at: Columns & { env: Env; gap: number }): Named[] {
	const knees = own.map(
		(label): Point => [label.from[0] + label.out[0] * KNEE, label.from[1] + label.out[1] * KNEE],
	);
	// A name's own line stands level with its knee, whatever is under it.
	const centres = dodge(
		own.map((label, i) => ({
			at: (knees[i]?.[1] ?? 0) + (heightOf(label) - LINE.pair) / 2,
			size: heightOf(label),
		})),
		{ min: at.top, max: at.bottom, gap: at.gap },
	);
	return own.map((label, i) => {
		const right = label.side === "right";
		const tall = heightOf(label);
		const top = (centres[i] ?? 0) - tall / 2;
		const y = top + LINE.pair / 2;
		const x = right ? at.right : at.left;
		const width = widthOf(label, at.env);
		const end: Point = [right ? x - CLEAR : x + CLEAR, y];
		const start: Point = [label.from[0] + label.out[0], label.from[1] + label.out[1]];
		return {
			...label,
			x,
			y,
			box: { x: right ? x : x - width, y: top, width, height: tall },
			leader: [start, knees[i] ?? start, end],
		};
	});
}

/** Every name set in its column, in the order given. */
export function placeNames(labels: readonly Label[], at: Columns & { env: Env }): Named[] {
	const gap = gapOf(labels);
	const placed = (["left", "right"] as const).flatMap((side) =>
		columnOf(
			labels.filter((label) => label.side === side),
			{ ...at, gap },
		),
	);
	const byKey = new Map(placed.map((one) => [one.key, one]));
	return labels.flatMap((label) => byKey.get(label.key) ?? []);
}
