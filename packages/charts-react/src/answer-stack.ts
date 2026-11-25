import {
	type Measure,
	pairKey,
	STACK_PAIRS,
	type StackData,
	type StackPart,
	type StackRow,
	stackOf,
} from "@derive-to/dashboards-charts";
import { OTHER_KEY, pointText, type Series, toSeries } from "@derive-to/dashboards-react";
import { type AnswerCell, cellsOf, valueAt } from "./answer-cells";
import { checkRead, type RowAt, refuseRepeats, type Shape, shapeOf } from "./answer-check";
import type { AnswerOf } from "./answer-rows";
import { measureOf } from "./from-answer";

// A tile's answer read as a stack: the first field's values are the rows, the second's the parts
// each row is split into, and the one value is each part's in each row. It is read as the
// dashboards read a split (`toSeries`): each named and keyed by its raw cell, Other last, a part
// in the palette place the dashboard's book gives that value of its field; and made a stack as
// long rows of a query are (`stackOf`): rows and parts in the order they first come, a pair the
// answer has no row for missing, two rows for one pair refused. A decimal the answer gives as
// text is taken by its digits, so a row's total says what its parts say however long it is.

/** What a stack reads of an answer. */
const STACK: Shape = {
	fields: [2, 2],
	values: [1, 1],
	expected: "two fields to group by (the rows, then the parts) and one value",
};

/** An answer read as a stack, with its measure and the way back from a segment to the answer. */
export type AnswerStack = {
	/**
	 * The stack: a row a value of the first field, a part a value of the second, each in the
	 * order it first comes and keyed by its raw cell; each value with the answer's own text; a
	 * pair the answer has no row for missing; Other where a limit folded it; each part in its
	 * palette place (`slot`) from the dashboard's book, so a value wears the colour it wears as a
	 * parts chart's category or a built-in tile's series.
	 */
	data: StackData;
	/** How the values read, from their column (`measureOf`): a rate is drawn side by side, never stacked. */
	measure: Measure;
	/**
	 * The answer's row behind a segment: the stop (a row) and its item (a part), as `<Chart
	 * onSelect>` gives them. None for a row with no item, and for an Other the chart made.
	 */
	rowAt: RowAt;
};

/** A row of the stack: its name, its key, and whether it is Other. */
const rowOf = (cell: AnswerCell, isOther: (point: number) => boolean): StackRow => ({
	key: cell.key,
	label: cell.point.x,
	...(isOther(cell.i) ? { other: true } : {}),
});

/** A part of the stack: its name, its key, its palette place, and whether it is Other. */
const partOf = (series: Series): StackPart => ({
	key: series.key,
	label: series.label,
	...(series.slot === undefined ? {} : { slot: series.slot }),
	...(series.key === OTHER_KEY ? { other: true } : {}),
});

/**
 * A tile's answer read as a stack (`stackChart`): two fields to group by, the rows' and the
 * parts', and one value. What is no answer, an answer of another shape, one with two rows for
 * one row and part, or a locale that is none, is refused with a `ChartInputError` that says
 * what it has.
 */
export function answerStack({ answer, slots, ...format }: AnswerOf): AnswerStack {
	checkRead(answer, format);
	const {
		fields,
		values: [value],
	} = shapeOf(answer, STACK);
	refuseRepeats(answer, { fields, words: STACK_PAIRS, format });
	const drawn = toSeries(answer, format, slots);
	const cells = cellsOf(drawn, drawn.series);
	// The pairs by key, so two values that read alike stay apart; named after.
	const long = stackOf(
		cells.map((cell) => {
			const text = pointText(answer, drawn, { point: cell.i, series: cell.series }, format);
			return {
				row: cell.key,
				part: cell.series.key,
				value: valueAt(answer, cell.row, cell.series.column),
				...(text === undefined ? {} : { text }),
			};
		}),
	);
	const rows = new Map(cells.map((cell) => [cell.key, rowOf(cell, drawn.isOther)]));
	const parts = new Map(drawn.series.map((series) => [series.key, partOf(series)]));
	// A segment is its row's and its part's: the stop and its item.
	const segments = new Map(cells.map((cell) => [pairKey(cell.key, cell.series.key), cell.row]));
	return {
		data: {
			...long,
			rows: long.rows.flatMap((row) => rows.get(row.label) ?? []),
			parts: long.parts.flatMap((part) => parts.get(part.label) ?? []),
		},
		measure: measureOf(value, format),
		rowAt: (stop, item) =>
			item === undefined ? undefined : segments.get(pairKey(stop.key, item.key)),
	};
}
