import { valueAxis } from "@derive-to/dashboards-charts";
import { formatTick } from "@derive-to/dashboards-react";
import type { Series } from "./series";

type Point = Readonly<Record<string, unknown>>;

/** About how many ticks a tile's plot has room for: what the chart kit asks for one 220 pixels tall. */
const TICKS = 5;

/** How a chart's values meet its axis: bars always stand on zero, lines leave it when far. */
export type AxisShape = { zero: "always" | "near"; stacked?: boolean };

/**
 * A value axis by the chart kit's own rule (`valueAxis`), so both kits draw the same one: round
 * steps past the data, counts in whole numbers (no 2.5 tasks), a stacked chart reaching its
 * tallest stack, and data below zero reached both ways.
 */
export function yAxis(
	series: readonly Series[],
	points: readonly Point[],
	locale: string | undefined,
	shape: AxisShape,
) {
	const column = series[0]?.column;
	const values = points.flatMap((p) =>
		series.map((s) => p[s.key]).filter((v): v is number => typeof v === "number"),
	);
	const tops = shape.stacked === true ? stackedTops(series, points) : [];
	const whole = column?.type === "int";
	const axis = valueAxis([...values, ...tops], {
		zero: shape.zero,
		reads: { whole },
		count: TICKS,
	});
	return {
		allowDecimals: !whole,
		// Every round step is drawn: a short tile never skips to 10, 30, 50.
		interval: 0 as const,
		tickFormatter: (value: number) => formatTick(value, column, locale),
		ticks: [...axis.ticks],
		domain: [axis.min, axis.max] as const,
	};
}

/** Each point's total over its series: a stacked bar reaches its sum, not its tallest part. */
function stackedTops(series: readonly Series[], points: readonly Point[]): number[] {
	return points.map((p) =>
		series.reduce((sum, s) => {
			const v = p[s.key];
			return typeof v === "number" && v > 0 ? sum + v : sum;
		}, 0),
	);
}

/** About how wide a character of a tick's text is drawn, in pixels. */
const TICK_CHAR = 7;

/** The width a value axis is given when its ticks are short. */
const AXIS_WIDTH = 56;

/**
 * A value axis's width up the side of a chart: the room its longest tick's text takes, and
 * never under the usual. A tick is written whole on one line: "1.67 min" in the usual width
 * broke over two and lost its end.
 */
export function axisWidth(axis: ReturnType<typeof yAxis>): number {
	const longest = Math.max(0, ...axis.ticks.map((tick) => axis.tickFormatter(tick).length));
	return Math.max(AXIS_WIDTH, longest * TICK_CHAR + 12);
}

/**
 * The room a chart whose bars lie down keeps past the end of its value axis. The last tick's
 * text is centred on the end of the axis, so half of it stands past the end: with no room
 * there it is cut ("6 se" for "6 sec").
 */
export function endRoom(axis: ReturnType<typeof yAxis>): number {
	const last = axis.ticks.at(-1) ?? 0;
	return Math.max(8, Math.ceil((axis.tickFormatter(last).length * TICK_CHAR) / 2));
}
