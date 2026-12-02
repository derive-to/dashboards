import type { Env } from "../data/types";
import { dodge } from "../layout/dodge";
import type { Point } from "../marks/ring";
import type { Box } from "../scene/types";
import { LINE, SPACE, TEXT } from "../theme";

// The names beside a ring. Each is set level, never bent along a curve: on the right of what is
// on the right, on the left of what is on the left. A name wants to stand level with its piece,
// close to the ring's edge, so its leader is short; where two would collide they are pushed apart
// down their side, each as little as it can be (`dodge`), keeping their order, and a name moved
// up or down follows the ring's curve in or out, so it stays as close as the ring lets it. It
// never comes in past where its own leader turns, so a leader always runs out to its name. A
// hairline ties each to its piece: straight out from the piece's edge, then across to its name.
// Under a name, or after it on its line, a quieter text may say an amount, for every name or for
// none.

/** How far out from its piece a leader runs before it turns for its name. */
export const KNEE = 6;

/** The room between a ring's edge and the names beside it: a leader's knee, and the gap kept between a mark and its number. */
export const BESIDE = KNEE + SPACE.value;

/** The room left between the end of a leader and the name it runs to. */
const CLEAR = 3;

/** The room between two names that each have a line under them, so each name reads with its own. */
const BETWEEN = 3;

/** How far past its knee a name reaches up or down at most: its own line and a line under it. */
export const REACH = KNEE + LINE.pair / 2 + LINE.tick;

/** A name to set beside a ring: whose it is, where its leader leaves its piece and which way is out, and its words. */
export type Label = {
	key: string;
	side: "left" | "right";
	/** A point on its piece's outer edge, and the way straight out from there, one pixel long. */
	from: Point;
	out: Point;
	/** Its name, cut to its column where it had to be, with the whole of it then. */
	name: { text: string; full?: string };
	second?: string;
	/** A quieter text after its name, on its line. */
	beside?: string | undefined;
	/** A quieter line under its name. */
	under?: string | undefined;
};

/** A name as set: where its text starts or ends, the middle of its name's line, its box, and its leader. */
export type Named = Label & { x: number; y: number; box: Box; leader: readonly Point[] };

/**
 * The edge of a ring a side's names follow: its middle, its outer radius, and how far up and
 * down from its middle the ring's pieces reach (all of its radius on a whole ring, less on a
 * loom's half ring), past which a name comes in no further.
 */
export type Edge = { cx: number; cy: number; outer: number; reach: number };

/** Where the names go: round each side's edge, and between a top and a bottom. */
export type Sides = { left: Edge; right: Edge; top: number; bottom: number; spread?: number };

/** How tall a name is with what is under it. */
const heightOf = (label: Pick<Label, "under" | "second">) =>
	LINE.pair +
	(label.second === undefined ? 0 : LINE.pair) +
	(label.under === undefined ? 0 : LINE.tick);

/** The room kept between two names of a column. */
const gapOf = (labels: readonly Pick<Label, "under" | "second">[]) =>
	labels.some((label) => label.under !== undefined) ? BETWEEN : 0;

/** How wide a name is with what is after it and under it. */
function widthOf(label: Pick<Label, "name" | "beside" | "under" | "second">, env: Env): number {
	const line =
		env.measure(label.name.text, TEXT.name) +
		(label.beside === undefined ? 0 : env.measure(label.beside, TEXT.name));
	return Math.max(
		line,
		label.second === undefined ? 0 : env.measure(label.second, TEXT.name),
		label.under === undefined ? 0 : env.measure(label.under, TEXT.tick),
	);
}

/** How tall each side's names are, stacked with the room kept between them. */
export function columnHeights(
	labels: readonly Pick<Label, "side" | "under" | "second">[],
): number[] {
	const gap = gapOf(labels);
	return (["left", "right"] as const).map((side) => {
		const own = labels.filter((label) => label.side === side);
		const tall = own.reduce((sum, label) => sum + heightOf(label), 0);
		return tall + gap * Math.max(0, own.length - 1);
	});
}

/**
 * How far out from its edge's middle, across, a name between two heights may start: as far as
 * the ring reaches at the nearer of them, its knee's room beyond that, and the gap to its leader.
 */
function hugAt(edge: Edge, top: number, bottom: number): number {
	const radius = edge.outer + KNEE;
	const near =
		top <= edge.cy && bottom >= edge.cy
			? 0
			: Math.min(Math.abs(top - edge.cy), Math.abs(bottom - edge.cy));
	const down = Math.min(near, edge.reach + KNEE, radius);
	return Math.sqrt(radius * radius - down * down) + CLEAR;
}

/** The names of one side, set: each as near level with its piece, and as near the ring, as the others leave it room. */
function columnOf(
	own: readonly Label[],
	at: Sides & { edge: Edge; env: Env; gap: number },
): Named[] {
	const knees = own.map(
		(label): Point => [label.from[0] + label.out[0] * KNEE, label.from[1] + label.out[1] * KNEE],
	);
	// A name's own line stands level with its knee, whatever is under it.
	const centres = dodge(
		own.map((label, i) => ({
			at:
				at.edge.cy +
				((knees[i]?.[1] ?? at.edge.cy) - at.edge.cy) * (at.spread ?? 1) +
				(heightOf(label) - LINE.pair) / 2,
			size: heightOf(label),
		})),
		{ min: at.top, max: at.bottom, gap: at.gap },
	);
	return own.map((label, i) => {
		const right = label.side === "right";
		const tall = heightOf(label);
		const top = (centres[i] ?? 0) - tall / 2;
		const y = top + LINE.pair / 2;
		const knee = knees[i] ?? label.from;
		const hug = hugAt(at.edge, top, top + tall);
		const x = right
			? Math.max(at.edge.cx + hug, knee[0] + CLEAR)
			: Math.min(at.edge.cx - hug, knee[0] - CLEAR);
		const width = widthOf(label, at.env);
		const end: Point = [right ? x - CLEAR : x + CLEAR, y];
		const start: Point = [label.from[0] + label.out[0], label.from[1] + label.out[1]];
		return {
			...label,
			x,
			y,
			box: { x: right ? x : x - width, y: top, width, height: tall },
			leader: [start, knee, end],
		};
	});
}

/** Every name set beside its side's edge, in the order given. */
export function placeNames(labels: readonly Label[], at: Sides & { env: Env }): Named[] {
	const gap = gapOf(labels);
	const placed = (["left", "right"] as const).flatMap((side) =>
		columnOf(
			labels.filter((label) => label.side === side),
			{ ...at, edge: at[side], gap },
		),
	);
	const byKey = new Map(placed.map((one) => [one.key, one]));
	return labels.flatMap((label) => byKey.get(label.key) ?? []);
}
