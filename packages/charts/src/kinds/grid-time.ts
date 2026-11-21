import { ChartInputError } from "../data/input-error";
import { keyOf, pairKey } from "../data/rows";
import type { Env, TimeX } from "../data/types";
import { periodNote, wordsOf } from "../data/words";
import { timeScale } from "../scale/time";
import { evenSize, meanIn, mergeOf, sizeFor } from "./columns-data";
import type { GridData } from "./grid-data";

/** A heat cell needs three pixels including its gutter. Unlike a bar it fills its entire band. */
const CELL = 3;

/**
 * The columns of buckets, each a time chart's column: a bucket the data covers only part of
 * says so ("so far"), as a stop over time does; stretches too many for the width are averaged
 * as columns are, and a singleton keeps its exact text and drill key.
 */
export function fitTimeGrid(given: GridData, time: TimeX, env: Env): GridData {
	if (given.columns.length !== time.buckets.length)
		throw new ChartInputError("columns", "Expected one grid column per time bucket.");
	const words = wordsOf(env);
	const data = {
		...given,
		columns: given.columns.map((column, i) => {
			const note = periodNote(time.buckets[i], words) ?? column.note;
			return note === undefined ? column : { ...column, note };
		}),
	};
	const width = Math.max(1, env.width);
	if (data.columns.length * CELL <= width) return data;
	const scale = timeScale(time, { from: 0, to: width }, true);
	const size = sizeFor(scale.band, CELL, 1);
	const merge = mergeOf(time, size);
	const { slots } = merge;
	if (slots.length === data.columns.length) return data;
	const columns = slots.map(({ from, to }) => {
		const first = data.columns[from];
		const last = data.columns[to - 1];
		if (first === undefined || last === undefined)
			throw new ChartInputError("columns", "A time grid needs one column per time bucket.");
		return to === from + 1
			? first
			: {
					key: pairKey(keyOf(first), keyOf(last)),
					label: first.label + " – " + last.label,
					note: words.averaged(to - from),
				};
	});
	return {
		rows: data.rows,
		columns,
		mergeNote: words.merged(size, time.grain, evenSize(merge) !== size),
		values: data.values.map((row) => slots.map((slot) => meanIn(row, slot))),
		...(data.texts === undefined
			? {}
			: {
					texts: data.texts.map((row) =>
						slots.map(({ from, to }) => (to === from + 1 ? row[from] : undefined)),
					),
				}),
	};
}
