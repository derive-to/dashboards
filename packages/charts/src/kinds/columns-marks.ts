import { pairKey } from "../data/rows";
import type { Env, Series, Value } from "../data/types";
import { type Stack, stackedAt } from "../layout/stack";
import { zeroIn } from "../marks/axes";
import { shadeKey, strengthBetween } from "../marks/shade";
import type { Box, Paint, SceneNode, TintFill } from "../scene/types";
import { LINE, MARK, paintAt, repeatsOf, roundedEnd, SURFACE } from "../theme";
import { FILL, type Merge, type Shade } from "./columns-data";
import { KEY_ROOM } from "./columns-layout";

/** Where a value stands in its stack: from where the ones before it ended, to where it ends. */
type Span = { from: number; to: number };

import type { Painted, TimePlot } from "./time-chart";

// A column chart's marks: one column per bucket, its series stacked with a hair of surface
// between two segments, or standing side by side from the zero line. A bucket the data covers
// only part of is faint, and a value that is not nothing is never drawn as nothing. With more
// buckets than pixels a column holds several buckets (`columns-data.ts`): the marks are drawn
// column by column, and a pointer still finds each bucket in the column it is drawn in. One
// series' columns may be shaded by their value (`Shade`): each as strong as its value is far
// from zero, on its one hue, with the key of that shade over the plot.

/** A column as it stands: its middle, its width, the name its marks are keyed by, and whether it is drawn faint. */
type Stand = { center: number; width: number; label: string; faint: boolean };

/** What columns are drawn with: where they stand, each series' colour, and which column each bucket is drawn in. */
export type ColumnAt = {
	frame: TimePlot;
	partial?: "faint" | "striped" | undefined;
	partialColor?: Paint | undefined;
	paints: readonly Paint[];
	stands: readonly Stand[];
	/** The series as given, a value a bucket, in the order their columns are drawn in. */
	given: readonly Series[];
	/** The column each bucket is drawn in, by the bucket's place. */
	slotOf: readonly number[];
	/** The stretch a pointer lights at a bucket, by the bucket's place (`litAt`). */
	lit: (bucket: number) => Pick<Box, "x" | "width">;
	/** How one series' columns are shaded by their value; left out, every column wears its colour whole. */
	shade?: Shade;
};

/** A column is never wider than this. */
const WIDEST = 56;
/** The room a pointer lights around a column, past its own width. */
const LIT = 10;

/**
 * The strengths a column shaded by its value runs between. The least is three tenths, well over
 * a heat grid's palest: a cell is as large at its palest as at its deepest, but a column near
 * zero is short as well as pale, and at a cell's eight hundredths it would not be seen at all.
 * The deepest is the colour itself, as a heat grid's is.
 */
const SHADED = { least: 0.3 };

/**
 * The stretch a pointer lights at each bucket. A bucket in a column of its own lights its own
 * band about its middle, or its column and a little past it, whichever is less. A bucket that
 * shares a column lights the stretch that column stands over, all of it, as every bucket drawn
 * in it does: the column is drawn across the whole stretch, which may reach past its buckets'
 * own time (the last runs to the end, and a bucket the data skips leaves its room in one), and
 * one of its buckets may have no stop (a panel's, with no value). So a pointer anywhere in a
 * column, at any height of the plot, finds a bucket drawn in it, the nearest of them, and never
 * one of the column beside it whose middle is nearer.
 *
 * A known gap: above and below the plot no band is lit, here as in every chart, and a pointer
 * there finds the bucket whose own middle is nearest. Under the end of a shared column that
 * may be a bucket drawn in the column beside it.
 */
function litAt(time: TimePlot["time"], merge: Merge, own: number): ColumnAt["lit"] {
	const about = (bucket: number, width: number) => ({ x: time.center(bucket) - width / 2, width });
	if (merge.size <= 1) return (bucket) => about(bucket, Math.min(time.band, own + LIT));
	return (bucket) => {
		const slot = merge.slots[merge.slotOf[bucket] ?? -1];
		if (slot === undefined) return about(bucket, time.band);
		const from = time.at(slot.start);
		return { x: from, width: time.at(slot.end) - from };
	};
}

/** A shaded column's tint, for a value some way along from zero to the furthest. */
const tintAt = (paint: Paint, along: number): TintFill => ({
	tint: paint,
	strength: strengthBetween(along, SHADED),
});

/**
 * A column's tint by its value, where the columns are shaded; nothing where they are not, or
 * where its period is not whole: such a column keeps the look it has unshaded, faint, and is
 * not judged by a value still running.
 */
const shadedBy = (at: Pick<ColumnAt, "shade">, value: Value, stand: Stand, paint: Paint) =>
	at.shade === undefined || value === null || stand.faint
		? undefined
		: tintAt(paint, at.shade.along(value));

/**
 * What the columns of a frame are drawn with. A bucket's own column is all one width, the
 * shortest bucket's; a column of several buckets fills its share of the stretch it stands over.
 */
export function columnAt(
	frame: TimePlot,
	paints: readonly Paint[],
	rows: { given: readonly Series[]; merge: Merge; shade?: Shade | undefined },
): ColumnAt {
	const { time } = frame;
	const own = Math.max(1, Math.min(WIDEST, time.band * FILL));
	const stands = rows.merge.slots.map((slot) => {
		const across = time.at(slot.end) - time.at(slot.start);
		return {
			center: (time.at(slot.start) + time.at(slot.end)) / 2,
			width: rows.merge.size > 1 ? across * FILL : own,
			label: slot.label,
			faint: slot.partial,
		};
	});
	const lit = litAt(time, rows.merge, own);
	const shade = rows.shade === undefined ? {} : { shade: rows.shade };
	return { frame, paints, stands, given: rows.given, slotOf: rows.merge.slotOf, lit, ...shade };
}

/**
 * The key of columns shaded by their value, on the line kept for it over the plot (`KEY_ROOM`),
 * from the picture's left edge as a legend is: the shade's two ends in words, and between them
 * the ramp the columns are filled by, in their hue. Nothing for columns that are not shaded.
 */
export function keyNodes(
	words: readonly [string, string],
	at: ColumnAt,
	env: Pick<Env, "measure">,
): SceneNode[] {
	if (at.shade === undefined) return [];
	const fill = paintAt(at.paints, 0);
	return shadeKey(
		{ words, fill: (along) => ({ fill: tintAt(fill, along) }) },
		{ x: 0, middle: at.frame.plot.y - KEY_ROOM + LINE.tick / 2, measure: env.measure },
	);
}

/** A bar's identity: its series and its column's first bucket, as the data names them; none for a column that is not there. */
function barKey(series: Series, stand: Stand | undefined): { key?: string } {
	return stand === undefined ? {} : { key: pairKey(series.key, stand.label) };
}

/** A series whose colour an earlier one wears: its bars hollow, ringed in a dash of its colour. */
function cued(repeats: boolean, color: Paint, partial: ReturnType<typeof partialStyle>) {
	if (!repeats) return partial;
	return { fill: SURFACE, ...partial, stroke: color, strokeWidth: MARK.hair, dash: MARK.repeat };
}

/** A column the data covers only part of, at either end, is drawn faint. */
function partialStyle(
	stand: Stand,
	color: Paint,
	style: Pick<ColumnAt, "partial" | "partialColor">,
) {
	if (!stand.faint) return {};
	const ink = style.partialColor ?? color;
	if (style.partial === "striped") return { fill: { stripe: ink } };
	if (style.partialColor !== undefined) return { fill: ink };
	return { opacity: MARK.partialFill, stroke: color, strokeWidth: MARK.hair, dash: MARK.moment };
}

/** The column a series' value at a bucket is drawn in, and the series' place among those drawn. */
function drawnAt(at: ColumnAt, one: Series, bucket: number) {
	const slot = at.slotOf[bucket];
	const place = at.given.indexOf(one);
	const stand = slot === undefined ? undefined : at.stands[slot];
	return slot === undefined || stand === undefined || place < 0
		? undefined
		: { slot, place, stand };
}

/** One segment of a stack: a hair of surface under it, and its outer end rounded when it is the last. */
function segment(
	span: Span,
	at: {
		style: Pick<ColumnAt, "partial" | "partialColor">;
		frame: TimePlot;
		fill: Paint;
		series: Series;
		stand: Stand;
		outer: boolean;
		repeats: boolean;
		/** Its tint, where the columns are shaded by their value. */
		tint?: TintFill | undefined;
	},
): SceneNode {
	const { frame, stand } = at;
	const top = frame.place(Math.max(span.from, span.to));
	const bottom = frame.place(Math.min(span.from, span.to));
	const up = span.to > span.from;
	const height = Math.max(MARK.least, bottom - top - (span.from === 0 ? 0 : MARK.hair));
	// A segment ends at its stack's sum, and one too small to see keeps its least height from
	// there toward zero: never across the zero line.
	const y = up ? Math.min(top, frame.place(0) - height) : top;
	return {
		kind: "rect",
		part: "bar",
		...barKey(at.series, stand),
		x: stand.center - stand.width / 2,
		y,
		width: stand.width,
		height,
		fill: at.tint ?? at.fill,
		...(at.outer ? { radius: roundedEnd(up ? "up" : "down") } : {}),
		...cued(at.repeats, at.fill, partialStyle(stand, at.fill, at.style)),
	};
}

/** A series' span at a place of a stack; nothing where it has no value. */
const spanIn = (stack: Stack, s: number, i: number): Span | undefined =>
	stackedAt(stack, s, i) ? { from: stack.from[s]?.[i] ?? 0, to: stack.to[s]?.[i] ?? 0 } : undefined;

/**
 * At each place, the last series that stacks up from zero and the last that stacks down (a value
 * of nothing counts as down): the one whose segment is its stack's outer end that way.
 */
function outerEnds(stack: Stack, series: number) {
	const up = new Int32Array(stack.places).fill(-1);
	const down = new Int32Array(stack.places).fill(-1);
	for (let s = 0; s < series; s++)
		for (let i = 0; i < stack.places; i++) {
			const span = spanIn(stack, s, i);
			if (span !== undefined) (span.to > span.from ? up : down)[i] = s;
		}
	return (s: number, i: number, rising: boolean) => (rising ? up : down)[i] === s;
}

/**
 * One column per bucket, its series stacked. Each series is named beside its last segment.
 * `series` are the series as drawn (a value a column), and `stack` their one stack.
 */
export function stackedBars(
	drawn: { series: readonly Series[]; stack: Stack },
	at: ColumnAt,
): Painted {
	const { series, stack } = drawn;
	const places = at.stands.length;
	// A segment is its stack's outer end when no later series stacks further the same way.
	const outer = outerEnds(stack, series.length);
	const repeats = repeatsOf(series.map((_one, s) => paintAt(at.paints, s)));
	const nodes = series.flatMap((one, s) =>
		at.stands.flatMap((stand, i) => {
			const span = spanIn(stack, s, i);
			if (span === undefined || span.from === span.to) return [];
			const end = outer(s, i, span.to > span.from);
			const fill = paintAt(at.paints, s);
			const look = { fill, series: one, stand, outer: end, repeats: repeats[s] === true };
			const tint = shadedBy(at, one.values[i] ?? null, stand, fill);
			return [segment(span, { style: at, frame: at.frame, ...look, tint })];
		}),
	);
	const middle = (s: number, i: number) => {
		const span = spanIn(stack, s, i);
		return span === undefined ? undefined : at.frame.place((span.from + span.to) / 2);
	};
	return {
		nodes,
		band: at.lit,
		labelY: (s) => middle(s, places - 1),
		// Each segment of a stack is found at its own middle: a pointer in it means its value, and
		// a tooltip keeps clear of it.
		markAt: (one, i) => {
			const found = drawnAt(at, one, i);
			const span = found === undefined ? undefined : spanIn(stack, found.place, found.slot);
			if (found === undefined || span === undefined) return;
			const top = at.frame.place(Math.max(span.from, span.to));
			const bottom = at.frame.place(Math.min(span.from, span.to));
			const { stand } = found;
			return {
				x: at.frame.time.center(i),
				y: at.frame.place((span.from + span.to) / 2),
				bounds: {
					x: stand.center - stand.width / 2,
					y: top,
					width: stand.width,
					height: bottom - top,
				},
			};
		},
	};
}

/**
 * Each bucket's series side by side, every bar from zero. `series` are the series as drawn: a
 * value a column.
 */
export function groupedBars(series: readonly Series[], at: ColumnAt): Painted {
	const { frame } = at;
	const zero = zeroIn(frame.plot, frame.place);
	const repeats = repeatsOf(series.map((_one, n) => paintAt(at.paints, n)));
	const count = Math.max(1, series.length);
	/** A series' bar in a column: its left edge and its width. */
	const barIn = (stand: Stand, place: number) => {
		const each = stand.width / count;
		return {
			x: stand.center - stand.width / 2 + place * each,
			width: Math.max(1, each - MARK.hair),
		};
	};
	const nodes = series.flatMap((s, n) =>
		s.values.flatMap((value, i): SceneNode[] => {
			const stand = at.stands[i];
			if (value === null || stand === undefined) return [];
			const height = Math.max(MARK.least, Math.abs(zero - frame.place(value)));
			return [
				{
					kind: "rect",
					part: "bar",
					...barKey(s, stand),
					...barIn(stand, n),
					// From zero up for a value above it, down for one below: never across it.
					y: value >= 0 ? zero - height : zero,
					height,
					fill: shadedBy(at, value, stand, paintAt(at.paints, n)) ?? paintAt(at.paints, n),
					radius: roundedEnd(value >= 0 ? "up" : "down"),
					...cued(
						repeats[n] === true,
						paintAt(at.paints, n),
						partialStyle(stand, paintAt(at.paints, n), at),
					),
				},
			];
		}),
	);
	return {
		nodes,
		band: at.lit,
		labelY: () => void 0,
		// Each column of a bucket is found at its own middle: a pointer in it means its value.
		markAt: (one, i) => {
			const drawn = drawnAt(at, one, i);
			const value = drawn === undefined ? null : (series[drawn.place]?.values[drawn.slot] ?? null);
			const bar = drawn === undefined ? undefined : barIn(drawn.stand, drawn.place);
			if (bar === undefined || value === null) return;
			const end = frame.place(value);
			const bounds = { ...bar, y: Math.min(zero, end), height: Math.abs(zero - end) };
			return { x: bar.x + bar.width / 2, y: (zero + end) / 2, bounds };
		},
	};
}

/** A shared column's rectangle belongs to every original reading that contributed to it. */
export function mergedTargets(painted: Painted, merge: Merge): Painted {
	if (merge.size <= 1) return painted;
	const points = new Map<string, { x: number; y: number; bounds: Box }>();
	for (const mark of painted.nodes) {
		if (mark.kind !== "rect" || mark.key === undefined) continue;
		const { x, y, width, height } = mark;
		points.set(mark.key, { x: x + width / 2, y: y + height / 2, bounds: { x, y, width, height } });
	}
	const slotAt = (i: number) => merge.slots[merge.slotOf[i] ?? -1];
	return {
		...painted,
		spanAt: (i) => {
			const slot = slotAt(i);
			return slot === undefined || slot.to <= slot.from + 1 ? undefined : [slot.from, slot.to];
		},
		markAt: (series, i) => {
			const slot = slotAt(i);
			const point = slot === undefined ? undefined : points.get(pairKey(series.key, slot.label));
			return point ?? painted.markAt?.(series, i);
		},
	};
}
