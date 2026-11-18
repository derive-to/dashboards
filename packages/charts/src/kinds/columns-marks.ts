import { pairKey } from "../data/rows";
import type { Series } from "../data/types";
import { type Span, stacked } from "../layout/stack";
import { zeroIn } from "../marks/axes";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, paintAt, roundedEnd } from "../theme";
import type { Painted, TimePlot } from "./time-chart";

// A column chart's marks: one column per bucket, its series stacked with a hair of surface
// between two segments, or standing side by side from the zero line. A bucket the data covers
// only part of is faint, and a value that is not nothing is never drawn as nothing.

/** What columns are drawn with: where they stand, each series' colour, and how wide one is. */
export type ColumnAt = { frame: TimePlot; paints: readonly Paint[]; width: number };

/** A column fills this much of its bucket, and is never wider than this. */
const FILL = 0.72;
const WIDEST = 56;

/** What the columns of a frame are drawn with. */
export const columnAt = (frame: TimePlot, paints: readonly Paint[]): ColumnAt => ({
	frame,
	paints,
	width: Math.max(1, Math.min(WIDEST, frame.time.band * FILL)),
});

/** A bar's identity: its series and its bucket, as the data names them; none for a bucket that is not there. */
function barKey(series: Series, frame: TimePlot, index: number): { key?: string } {
	const bucket = frame.buckets[index];
	return bucket === undefined ? {} : { key: pairKey(series.key, bucket.label) };
}

/** The room a pointer lights around a column, past its own width. */
const LIT = 10;

/** A bucket the data covers only part of, at either end, is drawn faint. */
const faint = (frame: TimePlot, index: number) =>
	frame.buckets[index]?.partial === undefined ? {} : { opacity: MARK.faint };

/** One segment of a stack: a hair of surface under it, and its outer end rounded when it is the last. */
function segment(
	span: Span,
	at: ColumnAt & { series: Series; place: number; index: number; outer: boolean },
): SceneNode {
	const { frame } = at;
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
		...barKey(at.series, frame, at.index),
		x: frame.time.center(at.index) - at.width / 2,
		y,
		width: at.width,
		height,
		fill: paintAt(at.paints, at.place),
		...(at.outer ? { radius: roundedEnd(up ? "up" : "down") } : {}),
		...faint(frame, at.index),
	};
}

/** One column per bucket, its series stacked. Each series is named beside its last segment. */
export function stackedBars(series: readonly Series[], at: ColumnAt): Painted {
	const places = at.frame.buckets.length;
	const spans = stacked(
		series.map((s) => s.values),
		places,
	);
	// A segment is its stack's outer end when no later series stacks further the same way.
	const outer = (s: number, i: number, up: boolean) =>
		spans.slice(s + 1).every((later) => {
			const span = later[i];
			return span === undefined || span.to > span.from !== up;
		});
	const nodes = spans.flatMap((row, s) =>
		row.flatMap((span, i) => {
			const one = series[s];
			if (span === undefined || one === undefined || span.from === span.to) return [];
			const end = outer(s, i, span.to > span.from);
			return [segment(span, { ...at, series: one, place: s, index: i, outer: end })];
		}),
	);
	const middle = (s: number, i: number) => {
		const span = spans[s]?.[i];
		return span === undefined ? undefined : at.frame.place((span.from + span.to) / 2);
	};
	return {
		nodes,
		band: Math.min(at.frame.time.band, at.width + LIT),
		labelY: (s) => middle(s, places - 1),
		// Each segment of a stack is found at its own middle: a pointer in it means its value.
		markAt: (one, i) => {
			const y = middle(series.indexOf(one), i);
			return y === undefined ? undefined : { x: at.frame.time.center(i), y };
		},
	};
}

/** Each bucket's series side by side, every bar from zero. */
export function groupedBars(series: readonly Series[], at: ColumnAt): Painted {
	const { frame } = at;
	const each = at.width / Math.max(1, series.length);
	const zero = zeroIn(frame.plot, frame.place);
	const nodes = series.flatMap((s, n) =>
		s.values.flatMap((value, i): SceneNode[] => {
			if (value === null) return [];
			const height = Math.max(MARK.least, Math.abs(zero - frame.place(value)));
			return [
				{
					kind: "rect",
					part: "bar",
					...barKey(s, frame, i),
					x: frame.time.center(i) - at.width / 2 + n * each,
					// From zero up for a value above it, down for one below: never across it.
					y: value >= 0 ? zero - height : zero,
					width: Math.max(1, each - MARK.hair),
					height,
					fill: paintAt(at.paints, n),
					radius: roundedEnd(value >= 0 ? "up" : "down"),
					...faint(frame, i),
				},
			];
		}),
	);
	return {
		nodes,
		band: Math.min(frame.time.band, at.width + LIT),
		labelY: () => void 0,
		// Each column of a bucket is found at its own middle: a pointer in it means its value.
		markAt: (one, i) => {
			const value = one.values[i] ?? null;
			const left = frame.time.center(i) - at.width / 2 + series.indexOf(one) * each;
			return value === null
				? undefined
				: { x: left + Math.max(1, each - MARK.hair) / 2, y: (zero + frame.place(value)) / 2 };
		},
	};
}
