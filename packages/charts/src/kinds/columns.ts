import { cleanTable } from "../data/clean";
import type { Env, Header, Series, TimeTable } from "../data/types";
import { addsUp, asShares, type Span, stacked } from "../layout/stack";
import type { Paint, Scene, SceneNode } from "../scene/types";
import { paintsOf } from "../theme";
import {
	endsFit,
	type Naming,
	type Painted,
	type TimeNotes,
	type TimePlot,
	timeChart,
} from "./time-chart";

// Values over time as columns: one per bucket, all one width. Several series stack when their
// values add up, with Other on top, and stand side by side when they do not (a rate is never
// stacked). The period still running is drawn faint, and a loss hangs below zero.

export type ColumnOptions = Header &
	TimeNotes & {
		/** Stacked (the default for values that add up), side by side, or as shares of the whole. */
		arrange?: "stacked" | "grouped" | "share";
		labels?: Naming;
	};

/** A column fills this much of its bucket, and is never wider than this. */
const FILL = 0.72;
const WIDEST = 56;
const ROUND = 3;
/** How faint the period still running is drawn. */
const OPEN = 0.45;

type Arranged = { series: Series[]; stack: boolean };

/** The series to draw and how: shares are stacked; values that do not add up stand side by side. */
function arranged(table: TimeTable, options: ColumnOptions, env: Env): Arranged {
	const wanted = options.arrange ?? "stacked";
	if (wanted === "grouped" || !addsUp(table.series))
		return { series: [...table.series], stack: false };
	if (wanted === "stacked") return { series: [...table.series], stack: true };
	return { series: asShares(table.series, table.x.buckets.length, env.locale), stack: true };
}

type Look = { frame: TimePlot; paints: readonly Paint[]; width: number };

/** A bucket the data covers only part of, at either end, is drawn faint. */
const faint = (frame: TimePlot, index: number) =>
	frame.buckets[index]?.partial === undefined ? {} : { opacity: OPEN };

/** One segment of a stack: a hair of surface under it, and its outer end rounded when it is the last. */
function segment(
	span: Span,
	at: Look & { series: number; index: number; outer: boolean },
): SceneNode {
	const { frame } = at;
	const top = frame.place(Math.max(span.from, span.to));
	const bottom = frame.place(Math.min(span.from, span.to));
	const round = at.outer ? ROUND : 0;
	return {
		kind: "rect",
		part: "bar",
		key: `${String(at.series)}:${String(at.index)}`,
		x: frame.time.center(at.index) - at.width / 2,
		y: top,
		width: at.width,
		height: Math.max(0.5, bottom - top - (span.from === 0 ? 0 : 1)),
		fill: at.paints[at.series] ?? "",
		radius: span.to > span.from ? [round, round, 0, 0] : [0, 0, round, round],
		...faint(frame, at.index),
	};
}

/** One column per bucket, its series stacked. Each series is named beside its last segment. */
function stackedBars(series: readonly Series[], look: Look): Painted {
	const places = look.frame.buckets.length;
	const spans = stacked(
		series.map((s) => s.values),
		places,
	);
	const outer = (s: number, i: number) =>
		spans.slice(s + 1).every((later) => later[i] === undefined);
	const nodes = spans.flatMap((row, s) =>
		row.flatMap((span, i) =>
			span === undefined || span.from === span.to
				? []
				: [segment(span, { ...look, series: s, index: i, outer: outer(s, i) })],
		),
	);
	return {
		nodes,
		band: Math.min(look.frame.time.band, look.width + 10),
		labelY: (s) => {
			const span = spans[s]?.[places - 1];
			return span === undefined ? undefined : look.frame.place((span.from + span.to) / 2);
		},
	};
}

/** Each bucket's series side by side, every bar from zero. */
function groupedBars(series: readonly Series[], look: Look): Painted {
	const { frame } = look;
	const each = look.width / Math.max(1, series.length);
	const zero = frame.place(Math.min(frame.axis.max, Math.max(frame.axis.min, 0)));
	const nodes = series.flatMap((s, n) =>
		s.values.flatMap((value, i): SceneNode[] => {
			if (value === null) return [];
			const y = frame.place(value);
			return [
				{
					kind: "rect",
					part: "bar",
					key: `${String(n)}:${String(i)}`,
					x: frame.time.center(i) - look.width / 2 + n * each,
					y: Math.min(y, zero),
					width: Math.max(1, each - 1),
					height: Math.max(0.5, Math.abs(zero - y)),
					fill: look.paints[n] ?? "",
					radius: value >= 0 ? [ROUND, ROUND, 0, 0] : [0, 0, ROUND, ROUND],
					...faint(frame, i),
				},
			];
		}),
	);
	return { nodes, band: Math.min(frame.time.band, look.width + 10), labelY: () => void 0 };
}

/** Beside the last column when the series stack and there is room; else in a legend. */
function namingOf(shape: Arranged, options: ColumnOptions, env: Env): Naming {
	if (options.labels !== undefined) return options.labels;
	if (shape.series.length < 2) return "none";
	// Beside the last column, a series with no value there would have no name at all.
	const allThere = shape.series.every((s) => (s.values.at(-1) ?? null) !== null);
	return shape.stack && allThere && endsFit(shape.series.length, options, env) ? "end" : "legend";
}

/** Every height the axis must reach: the stacks' ends, or each bar's own value. */
function reachOf(shape: Arranged, places: number): number[] {
	const values = shape.series.map((s) => s.values);
	if (!shape.stack) return values.flat().filter((v) => v !== null);
	return stacked(values, places)
		.flat()
		.flatMap((span) => (span === undefined ? [] : [span.to]));
}

/** A column chart of series over time. */
export function columnChart(given: TimeTable, options: ColumnOptions, env: Env): Scene {
	const table = cleanTable(given);
	const shape = arranged(table, options, env);
	const paints = paintsOf(shape.series);
	return timeChart(
		{
			what: "Column chart",
			table: { x: table.x, series: shape.series },
			header: options,
			notes: options,
			paints,
			naming: namingOf(shape, options, env),
			values: reachOf(shape, table.x.buckets.length),
			zero: "always",
			bands: true,
		},
		env,
		(frame) => {
			const look = { frame, paints, width: Math.max(1, Math.min(WIDEST, frame.time.band * FILL)) };
			return shape.stack ? stackedBars(shape.series, look) : groupedBars(shape.series, look);
		},
	);
}
