import type { BarRow, Measure, Value, ValueIn } from "@derive-to/dashboards-charts";
import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import {
	type CellFormat,
	type Drawn,
	pointCell,
	type Series,
	type SeriesSlots,
	seriesSlots,
	toSeries,
} from "@derive-to/dashboards-react";
import { chartValue, rowsBy } from "./answer-cells";
import { type Answer, checkRead, fieldsOf, type RowAt, type Shape, shapeOf } from "./answer-check";
import { slotOf } from "./answer-slots";
import { exactSum } from "./exact-sum";
import { barRowsOf, measureOf } from "./from-answer";

// What a chart of one value a category draws of an answer: a parts chart, a treemap, ranked
// bars. The built-in bar tile reads its bars by this rule, and a host's own renderer of a kind
// no tile draws reads its rows by it too (`answerRows`), so the two never read one answer two
// ways. A category a host's renderer draws also wears its palette place from the dashboard's
// book, so it has the colour it has on every other tile; and its value is a decimal's own
// digits where the answer gives it as text, so a whole's total says what its parts say.

/** What rows of one value a category read of an answer. */
const ROWS: Shape = {
	fields: [1, Number.POSITIVE_INFINITY],
	values: [1, Number.POSITIVE_INFINITY],
	expected: "a field to group by (the categories), then any that split them, and a value",
};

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

/**
 * What a reader of a tile's answer reads: a renderer's answer, how its cells read, and the
 * dashboard's palette book (a renderer's `slots`), so a value has one colour on every tile.
 */
export type AnswerOf = CellFormat & {
	answer: Answer;
	slots?: SeriesSlots | undefined;
};

/** An answer's rows as a chart of one value a category takes them, with their measure and the way back to the answer. */
export type AnswerRows = {
	/**
	 * A row per category, in the answer's order: named as the tile names it, keyed by its raw
	 * cell, its value (a number, or a decimal's own digits as the answer gives them, a split's
	 * parts added up exactly) with the answer's own text for it, Other where a limit folded it,
	 * and its palette place (`slot`) from the dashboard's book. A parts chart and a treemap take
	 * these as they are; a category wears in a parts chart the colour it wears as a stack's part.
	 */
	rows: BarRow[];
	/** How the values read, from their column (`measureOf`): whether they add up among it. */
	measure: Measure;
	/**
	 * The row of the answer behind a stop, for `drill.open` and `drill.props`; none for a stop
	 * no one row stands behind (a split's parts summed, an Other the chart made).
	 */
	rowAt: RowAt;
};

/**
 * A row's value as a chart takes it: its one cell's (`chartValue`), or its parts' cells added up
 * exactly when any is a decimal the answer gives as text, each number by its shortest digits;
 * the parts' numbers added up when every one is a number.
 */
function exactValue(
	row: BarRow<Value>,
	at: { answer: Answer; drawn: Drawn; series: readonly Series[]; point: number },
): ValueIn {
	const { point, drawn } = at;
	const cells = at.series.flatMap((series) =>
		typeof drawn.points[point]?.[series.key] === "number"
			? [pointCell(at.answer, drawn, { point, series }) ?? null]
			: [],
	);
	if (cells.every((cell) => typeof cell === "number")) return row.value;
	const [only] = cells;
	const sum = cells.length === 1 ? only : exactSum(cells);
	return sum === undefined ? row.value : chartValue(sum);
}

/** Each row's palette place, by the field its categories are values of. */
function slotted(
	rows: readonly BarRow[],
	at: { xAt: (point: number) => ResultCell; column: ResultColumn | undefined; slots: SeriesSlots },
): BarRow[] {
	const { column } = at;
	if (column === undefined) return [...rows];
	return rows.map((row, i) =>
		row.other === true ? row : { ...row, ...slotOf(at.slots, { column, cell: at.xAt(i) }) },
	);
}

/**
 * A renderer's answer read as rows of one value a category, by the rule the built-in bar tile
 * reads its bars by (`categoryOf`), for a kind no tile draws: `partsChart`, `treemapChart`. An
 * answer with no rows is read as no rows. What is no answer (none, or one whose columns or rows
 * are not lists), an answer of another shape (no field to group by, or no value), or a locale
 * that is none, is refused with a `ChartInputError` that says what it has, as every reader's.
 */
export function answerRows({ answer, slots, ...format }: AnswerOf): AnswerRows {
	checkRead(answer, format);
	const {
		values: [value],
	} = shapeOf(answer, ROWS);
	const book = slots ?? seriesSlots();
	const drawn = toSeries(answer, format, book);
	const drew = categoryOf(drawn.series, { split: drawn.split, format });
	// A split of no rows has no series yet: no rows, of its value.
	if (drew === undefined)
		return { rows: [], measure: measureOf(value, format), rowAt: rowsBy(new Map(), "stop") };
	const bars = barRowsOf(drawn, { answer, format, series: drew.series });
	const one = drew.split === "summed" ? undefined : drew.series[0];
	const [column] = fieldsOf(answer);
	// A row is its point's, in the points' order, as its palette place is.
	const exact = bars.data.map((row, point) => ({
		...row,
		value: exactValue(row, { answer, drawn, series: drew.series, point }),
	}));
	return {
		rows: slotted(exact, { xAt: (i) => drawn.xAt(i), column, slots: book }),
		measure: drew.measure,
		rowAt: (stop) => {
			const point = bars.pointOf.get(stop.key);
			return point === undefined || one === undefined ? undefined : drawn.rowAt(point, one.key);
		},
	};
}
