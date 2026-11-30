import { drawable, finiteRange, readValues } from "../data/clean";
import { said } from "../data/format";
import { ChartInputError } from "../data/input-error";
import { fractionAlong } from "../data/range";
import type { Named } from "../data/rows";
import type { Measure, Value, ValueIn } from "../data/types";

// A grid's data before any of it is drawn: what it is given, cleaned, and how dark each value
// is on the way from the lowest to the highest.

export type GridData<V extends ValueIn = Value> = {
	/** The rows and the columns, each by its label and, when two may share one, its key. */
	rows: readonly Named[];
	/** How neighbouring time buckets were averaged across the grid, when applicable. */
	mergeNote?: string;
	columns: readonly (Named & { note?: string })[];
	/** `values[row][column]`. */
	values: readonly (readonly V[])[];
	/**
	 * `texts[row][column]`: a value as the host writes it, where it has its own text for it (an
	 * exact amount keeps every digit a float would lose); the measure's text where left out.
	 */
	texts?: readonly (readonly (string | undefined)[])[];
};

/**
 * A cell's value as it is written in full: the host's own text for it, else the measure's. The
 * one writer of a cell for its stop, its row of the table and its number on the picture where
 * that has room.
 */
export const cellText = (
	data: GridData,
	measure: Measure,
	at: { row: number; column: number; value: number },
) => said(data.texts?.[at.row]?.[at.column]) ?? measure.text(at.value);

/**
 * The grid as it can be drawn: a value that is not a finite number is none, and one given as
 * decimal text is written with every digit.
 */
export function cleaned(data: GridData<ValueIn>, measure: Measure): GridData {
	// A row of values a row, none longer than the columns: a cell with no row or column has no place.
	const { rows, columns, values } = data;
	if (values.length !== rows.length)
		throw new ChartInputError(
			"values",
			`Expected a list of values for each of the ${String(rows.length)} rows.`,
		);
	for (const [r, row] of values.entries())
		if (row.length > columns.length)
			throw new ChartInputError(
				`values[${String(r)}]`,
				`Expected at most ${String(columns.length)} values, one a column.`,
			);
	const read = values.map((row, r) =>
		readValues(row, (v, c) => drawable(v, "values[#][#]", r, c), {
			measure,
			texts: data.texts?.[r],
		}),
	);
	const texts = read.some((row) => row.texts !== undefined)
		? { texts: read.map((row, r) => row.texts ?? data.texts?.[r] ?? []) }
		: {};
	return { ...data, values: read.map((row) => row.values), ...texts };
}

/**
 * How dark a value's cell is, from 0 to 1 across the range given, else the data's own. A range
 * of one value (every cell alike, or one cell) is opened from zero to it, as a value axis opens
 * a flat span: values all alike and above zero are drawn deep, not as the lowest there could be.
 */
export function shadeOf(from: number, to: number): (value: number) => number {
	const [low, high] = from === to ? [Math.min(0, from), Math.max(0, to)] : [from, to];
	const fraction = fractionAlong(low, high);
	return (value) => Math.max(0, Math.min(1, fraction(value)));
}

/**
 * The least and the most of a grid's values, read once each with no list made of them: a grid's
 * height is asked before every layout, and its legend's room is part of the answer.
 */
function endsOf(values: GridData["values"]): readonly [number, number] {
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (const row of values)
		for (const value of row) {
			if (value === null) continue;
			low = Math.min(low, value);
			high = Math.max(high, value);
		}
	return [low, high];
}

/**
 * How a grid is shaded: how dark each value is, whether below zero takes a second hue (a shared
 * zero and equal strength at equal distances from it on a mixed-sign heatmap), and the ends of
 * the range the shade runs between, which its legend writes.
 */
export function colorsOf(
	data: GridData,
	range: readonly [number, number] | undefined,
	diverging = false,
) {
	const ends = finiteRange(range) ?? endsOf(data.values);
	const [low, high] = ends;
	if (diverging && low < 0 && high > 0) {
		const magnitude = Math.max(-low, high);
		return {
			mixed: true,
			shade: (value: number) => Math.min(1, Math.abs(value) / magnitude),
			ends,
		};
	}
	return { mixed: false, shade: shadeOf(low, high), ends };
}
