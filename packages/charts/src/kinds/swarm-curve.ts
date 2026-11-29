import {
	type Band,
	bandsOf,
	curveCount,
	FEWEST,
	onePoint,
	type Sorted,
	sharesIn,
	sortedOf,
} from "../data/bands";
import type { Measure } from "../data/types";
import { counted, firstFew, summary } from "../describe";
import { areaPath, linePath } from "../marks/lines";
import type { Box, Paint, SceneNode } from "../scene/types";
import { MARK } from "../theme";
import type { SwarmRow } from "./swarm-data";
import type { SwarmLayout } from "./swarm-layout";
import { rowPaint, type SwarmAt } from "./swarm-marks";

// A swarm's curves, when asked for: over each row's pile, that row's spread as a smooth line
// through its share of its own values in each band, over a pale fill, on the bands every row
// shares, cut as the density chart cuts them (`data/bands.ts`). Each row's curve is scaled to its
// own tallest band, so a narrow row does not flatten the rest; the summary says so. A row of
// fewer than thirty values gets none. The curves add marks under the dots and words after the
// summary, and change nothing else: the dots, the medians, the names and the axis are as they
// are with no curve. The axis runs from the lowest value to the highest, and round bands reach
// a little past both ends: the first band starts and the last band ends where the axis does, so
// every curve stays inside the plot, and no band holds a value it did not hold before.

/** A row's curve: its row, its slot among the rows drawn, its share in each band, and the places it passes through. */
export type RowCurve = {
	row: SwarmRow;
	slot: number;
	shares: readonly number[];
	points: readonly { x: number; y: number }[];
	/** The line every share stands on: the foot of the row's pile. */
	foot: number;
};

/** The swarm's curves: the bands its rows share, each curve drawn, and the rows drawn with too few values for one. */
export type Curves = {
	bands: readonly Band[];
	curves: readonly RowCurve[];
	few: readonly SwarmRow[];
};

/** The values of a row, sorted once a row. */
const SORTED = new WeakMap<SwarmRow, Sorted>();
const sortedRow = (row: SwarmRow): Sorted => {
	const known = SORTED.get(row);
	if (known !== undefined) return known;
	const made = sortedOf(row.points.map((point) => point.value));
	SORTED.set(row, made);
	return made;
};

/** The bands with their two outer edges held to the axis's run, so no curve is drawn past it. */
function heldTo(bands: readonly Band[], run: { min: number; max: number }): Band[] {
	const last = bands.length - 1;
	return bands.map((band, i) => ({
		from: i === 0 ? Math.max(band.from, run.min) : band.from,
		to: i === last ? Math.min(band.to, run.max) : band.to,
	}));
}

/** The run of bands from a row's first with a share to its last: the stretch its curve is drawn over. */
function heldRun(shares: readonly number[]): { from: number; to: number } {
	const from = shares.findIndex((share) => share > 0);
	return { from, to: shares.findLastIndex((share) => share > 0) + 1 };
}

/**
 * The places a row's curve passes through, over the bands from its first with a share to its
 * last (past them it has none, and a line along its foot would read as one more axis): the foot
 * at the first such band's outer edge, its share in each at the band's middle, scaled so its
 * tallest share reaches the top of its pile, and the foot again at the last's outer edge.
 */
function placesOf(
	shares: readonly number[],
	at: { bands: readonly Band[]; pile: Box; x: (value: number) => number },
) {
	const { pile, x } = at;
	const foot = pile.y + pile.height;
	const peak = Math.max(...shares);
	const run = heldRun(shares);
	const bands = at.bands.slice(run.from, run.to);
	const [first, last] = [bands[0], bands.at(-1)];
	if (first === undefined || last === undefined || !(peak > 0)) return [];
	return [
		{ x: x(first.from), y: foot },
		...bands.map((band, i) => ({
			x: x(band.from + (band.to - band.from) / 2),
			y: foot - ((shares[run.from + i] ?? 0) / peak) * pile.height,
		})),
		{ x: x(last.to), y: foot },
	];
}

/**
 * The swarm's curves for its layout: the bands cut from every drawn row's values together, as
 * many as the rows with a curve ask for (`curveCount`), each such row's shares in them, and the
 * rows with too few values. None when the values all read alike, which no curve can be drawn of.
 */
export function curvesOf(layout: SwarmLayout, measure: Measure): Curves {
	const enough = layout.kept.filter((row) => row.points.length >= FEWEST);
	const few = layout.kept.filter((row) => row.points.length < FEWEST);
	const all = sortedOf(layout.kept.flatMap((row) => row.points.map((point) => point.value)));
	const count = curveCount(
		all,
		enough.map((row) => sortedRow(row)),
	);
	const cut = bandsOf(all, {
		width: layout.plot.width,
		text: measure.text,
		whole: measure.whole,
		count,
	});
	if (enough.length === 0 || onePoint(cut, measure.text)) return { bands: [], curves: [], few };
	const bands = heldTo(cut, layout.axis);
	const curves = enough.flatMap((row): RowCurve[] => {
		const slot = layout.kept.indexOf(row);
		const pile = layout.piles[slot];
		if (pile === undefined) return [];
		const shares = sharesIn(sortedRow(row), bands);
		const points = placesOf(shares, { bands, pile, x: layout.x });
		return points.length === 0 ? [] : [{ row, slot, shares, points, foot: pile.y + pile.height }];
	});
	return { bands, curves, few };
}

/** The curves' marks, keyed by their rows: every fill first, then every line, so no line lies under another row's fill. */
function curveNodes(curves: Curves, paint: (slot: number) => Paint): SceneNode[] {
	return [
		...curves.curves.map(
			(curve): SceneNode => ({
				kind: "path",
				part: "wash",
				key: curve.row.key,
				d: areaPath(curve.points, curve.foot, "smooth"),
				fill: paint(curve.slot),
				opacity: MARK.wash,
			}),
		),
		...curves.curves.map(
			(curve): SceneNode => ({
				kind: "path",
				part: "line",
				key: curve.row.key,
				d: linePath(curve.points, "smooth"),
				stroke: paint(curve.slot),
				strokeWidth: MARK.context,
			}),
		),
	];
}

/** The curves' marks in their rows' colours: none when no curve was asked for. */
export const curveMarks = (curves: Curves | undefined, at: SwarmAt): SceneNode[] =>
	curves === undefined ? [] : curveNodes(curves, (slot) => rowPaint(slot, at));

/** The swarm's curves when they are asked for and its rows have room: else none. */
export const curvesFor = (
	layout: SwarmLayout,
	at: { curve?: boolean | undefined; measure: Measure; roomy: boolean },
): Curves | undefined => (at.curve === true && at.roomy ? curvesOf(layout, at.measure) : undefined);

/** The swarm's summary with what its curves add after it: as it is with none. */
export const curvedSummary = (plain: string, curves: Curves | undefined, grouped: boolean) =>
	curves === undefined ? plain : summary([plain], curvesSaid(curves, grouped));

/**
 * What the summary adds of the curves: that each row's curve is scaled to its own peak, when
 * more than one is drawn; and which rows drawn have too few values for one, each with its count
 * ("Trial (8)"), or the one row's count when the points are in no group.
 */
function curvesSaid(curves: Curves, grouped: boolean): (string | undefined)[] {
	const { few } = curves;
	const named = grouped
		? firstFew(few, (row) => `${row.label} (${String(row.points.length)})`)
		: counted(few[0]?.points.length ?? 0, "point");
	return [
		curves.curves.length > 1 ? "Each row's curve is scaled to its own peak" : undefined,
		few.length > 0 ? `Too few for a curve: ${named}` : undefined,
	];
}
