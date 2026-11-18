import { drawable } from "../data/clean";
import { least, most } from "../data/range";
import type { Named } from "../data/rows";
import type { Value } from "../data/types";

// A grid's data before any of it is drawn: what it is given, cleaned, and how dark each value
// is on the way from the lowest to the highest.

export type GridData = {
	/** The rows and the columns, each by its label and, when two may share one, its key. */
	rows: readonly Named[];
	columns: readonly Named[];
	/** `values[row][column]`. */
	values: readonly (readonly Value[])[];
	/**
	 * `texts[row][column]`: a value as the host writes it, where it has its own text for it (an
	 * exact amount keeps every digit a float would lose); the measure's text where left out.
	 */
	texts?: readonly (readonly (string | undefined)[])[];
};

/** The grid as it can be drawn: a value that is not a finite number is none. */
export const cleaned = (data: GridData): GridData => ({
	...data,
	values: data.values.map((row) => row.map((v) => drawable(v))),
});

/**
 * How dark a value's cell is, from 0 to 1 across the range given, else the data's own. A range
 * of one value (every cell alike, or one cell) is opened from zero to it, as a value axis opens
 * a flat span: values all alike and above zero are drawn deep, not as the lowest there could be.
 */
export function shadeOf(
	data: GridData,
	range: readonly [number, number] | undefined,
): (value: number) => number {
	const all = data.values.flat().filter((v) => v !== null);
	const [from, to] = range ?? [least(all), most(all)];
	const [low, high] = from === to ? [Math.min(0, from), Math.max(0, to)] : [from, to];
	const span = high - low || 1;
	return (value) => Math.max(0, Math.min(1, (value - low) / span));
}
