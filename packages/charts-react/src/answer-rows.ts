import type { BarRow, HoverStop, Measure, Value } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import {
	type CellFormat,
	type Series,
	type SeriesSlots,
	toSeries,
} from "@derive-to/dashboards-react";
import { barRowsOf, measureOf } from "./from-answer";

// What a chart of one value a category draws of an answer: a parts chart, a treemap, ranked
// bars. The built-in bar tile reads its bars by this rule, and a host's own renderer of a kind
// no tile draws reads its rows by it too (`answerRows`), so the two never read one answer two
// ways.

/** How bars by category draw a split: its parts summed, its first part alone, or not split. */
export type Split = "summed" | "first" | undefined;

/**
 * What a chart of one value a category draws of some series: the one series, or a split's
 * parts. A split of a measure that adds up is drawn whole, each bar the sum of its parts, which
 * has no one cell behind it; one that does not (a rate) cannot be summed, so its first part is
 * drawn, its measure named by its column and then that part ("Done · high"), as the dashboards
 * join a split's names. Of several measures, the first is drawn. None when there is no series.
 */
export function categoryOf(
	series: readonly Series[],
	at: { split: boolean; format: CellFormat },
): { split: Split; series: readonly Series[]; measure: Measure } | undefined {
	const [first] = series;
	if (first === undefined) return undefined;
	const own = measureOf(first.column, at.format);
	const split: Split = at.split ? (own.additive === false ? "first" : "summed") : undefined;
	return {
		split,
		series: split === "summed" ? series : [first],
		measure: split === "first" ? { ...own, label: `${own.label} · ${first.label}` } : own,
	};
}

/** What `answerRows` reads: a renderer's answer, how its cells read, and the dashboard's palette book. */
export type AnswerOf = CellFormat & {
	answer: Pick<TileAnswer, "columns" | "rows" | "time">;
	slots?: SeriesSlots | undefined;
};

/** An answer's rows as a chart of one value a category takes them, with their measure and the way back to the answer. */
export type AnswerRows = {
	/**
	 * A row per category, in the answer's order: named as the tile names it, keyed by its raw
	 * cell, its value with the answer's own text for it, Other where a limit folded it. A parts
	 * chart, a treemap and ranked bars take these as they are.
	 */
	rows: BarRow<Value>[];
	/** How the values read, from their column (`measureOf`): whether they add up among it. */
	measure: Measure;
	/**
	 * The row of the answer behind a stop, for `drill.open` and `drill.props`; none for a stop
	 * no one row stands behind (a split's parts summed, an Other the chart made).
	 */
	rowAt: (stop: HoverStop) => number | undefined;
};

/**
 * A renderer's answer read as rows of one value a category, by the rule the built-in bar tile
 * reads its bars by (`categoryOf`), for a kind no tile draws: `partsChart`, `treemapChart`.
 * None when the answer has no value to draw.
 */
export function answerRows({ answer, slots, ...format }: AnswerOf): AnswerRows | undefined {
	const drawn = toSeries(answer, format, slots);
	const drew = categoryOf(drawn.series, { split: drawn.split, format });
	if (drew === undefined) return undefined;
	const bars = barRowsOf(drawn, { answer, format, series: drew.series });
	const one = drew.split === "summed" ? undefined : drew.series[0];
	return {
		rows: bars.data,
		measure: drew.measure,
		rowAt: (stop) => {
			const point = bars.pointOf.get(stop.key);
			return point === undefined || one === undefined ? undefined : drawn.rowAt(point, one.key);
		},
	};
}
