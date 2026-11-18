import { formatTick } from "@derive-to/dashboards-react";
import type { Series } from "./series";

/**
 * A percent axis's ticks: from 0 up past the data in a step a person reads (5%, 10%, 25%...),
 * so it reads 0, 10, 20, 30% and never 6.5%. All zero reaches 100%, not 400% of nothing.
 */
export function percentTicks(max: number, full: number): number[] {
	const top = max > 0 ? max : full;
	const step =
		[0.05, 0.1, 0.2, 0.25, 0.5, 1].map((s) => s * full).find((s) => top / s <= 5) ?? full;
	const count = Math.ceil(top / step - 1e-9);
	return Array.from({ length: count + 1 }, (_v, i) => Number((i * step).toFixed(6)));
}

/**
 * A value axis's ticks: from 0 up past the data in a step a person reads (1, 2, 2.5 or 5 times
 * a power of ten), four or five steps, so it reads 0, 50, 100, 150 and never 35, 70, 105. A
 * count steps in whole numbers only.
 */
export function niceTicks(max: number, whole: boolean): number[] {
	if (!(max > 0)) return [0, 1];
	const rough = max / 4;
	const power = 10 ** Math.floor(Math.log10(rough));
	const step =
		[1, 2, 2.5, 5, 10]
			.map((m) => m * power)
			.filter((s) => !whole || Number.isInteger(s))
			.find((s) => max / s <= 5) ?? Math.max(1, Math.ceil(rough));
	const count = Math.ceil(max / step - 1e-9);
	return Array.from({ length: count + 1 }, (_v, i) => Number((i * step).toPrecision(12)));
}

type Point = Readonly<Record<string, unknown>>;

/**
 * A value axis that reads at a glance: counts tick in whole numbers (no 2.5 tasks), percents on
 * round steps of the whole, anything else on round steps from 0; a stacked chart reaches its
 * tallest stack. Data below zero keeps the kit's own ticks, which reach both ways.
 */
export function yAxis(
	series: readonly Series[],
	points: readonly Point[],
	locale?: string,
	stacked = false,
) {
	const { whole, percentOf } = shapeOf(series[0]?.column);
	const values = points.flatMap((p) =>
		series.map((s) => p[s.key]).filter((v): v is number => typeof v === "number"),
	);
	const top = Math.max(0, ...(stacked ? stackedTops(series, points) : []), ...values);
	const ticks = values.some((v) => v < 0) ? undefined : ticksFor(top, percentOf, whole);
	return {
		allowDecimals: !whole,
		// Every round step is drawn: a short tile never skips to 10, 30, 50.
		interval: 0 as const,
		tickFormatter: axisFormat(series, locale),
		...(ticks === undefined ? {} : { ticks, domain: [0, ticks.at(-1) ?? 1] as const }),
	};
}

/** What an axis reads of its column: whole counts, and a percent's whole (1 or 100). */
function shapeOf(column: Series["column"] | undefined) {
	if (column === undefined) return { whole: false, percentOf: undefined };
	const percentOf = column.format === "percent" ? (column.fraction === true ? 1 : 100) : undefined;
	return { whole: column.type === "int", percentOf };
}

/** A percent axis ticks on steps of its whole; any other on round steps from 0. */
const ticksFor = (top: number, percentOf: number | undefined, whole: boolean) =>
	percentOf === undefined ? niceTicks(top, whole) : percentTicks(top, percentOf);

/** Each point's total over its series: a stacked bar reaches its sum, not its tallest part. */
function stackedTops(series: readonly Series[], points: readonly Point[]): number[] {
	return points.map((p) =>
		series.reduce((sum, s) => {
			const v = p[s.key];
			return typeof v === "number" && v > 0 ? sum + v : sum;
		}, 0),
	);
}

function axisFormat(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	return (value: number) => formatTick(value, column, locale);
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
	const ticks = "ticks" in axis ? axis.ticks : [];
	const longest = Math.max(0, ...ticks.map((tick) => axis.tickFormatter(tick).length));
	return Math.max(AXIS_WIDTH, longest * TICK_CHAR + 12);
}

/**
 * The room a chart whose bars lie down keeps past the end of its value axis. The last tick's
 * text is centred on the end of the axis, so half of it stands past the end: with no room
 * there it is cut ("6 se" for "6 sec"). `top` is the largest value, for an axis whose ticks
 * are the kit's own.
 */
export function endRoom(axis: ReturnType<typeof yAxis>, top: number): number {
	const last = "ticks" in axis ? (axis.ticks.at(-1) ?? top) : top;
	return Math.max(8, Math.ceil((axis.tickFormatter(last).length * TICK_CHAR) / 2));
}
