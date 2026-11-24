import { drawable, readValues } from "../data/clean";
import { said } from "../data/format";
import { ChartInputError } from "../data/input-error";
import { keyOf, type Named } from "../data/rows";
import type { Measure, Toned, Value, ValueIn } from "../data/types";

// A stack's data before any of it is drawn: rows, each split into the same parts, with a value
// for every row and part (`values[row][part]`, the shape a heat grid takes), checked and
// cleaned. From query rows of (category, part, value), the rows are the categories, the parts
// the parts, and each value goes in its row's list at its part's place; a pair the query had no
// row for is null, which is missing, never zero.

/** A row of a stack: a category whose bar is split into the parts. Other is drawn last. */
export type StackRow = Named & { other?: boolean };

/** A part every row is split into: its own place in the palette or colour, or Other. */
export type StackPart = Named & Toned;

export type StackData<V extends ValueIn = Value> = {
	rows: readonly StackRow[];
	parts: readonly StackPart[];
	/** `values[row][part]`: a row's list may be shorter than the parts, the rest missing. */
	values: readonly (readonly V[])[];
	/** `texts[row][part]`: a value as the host writes it, where it has its own text for it. */
	texts?: readonly (readonly (string | undefined)[])[];
};

/** How the bars stand: each as long as its total, cut into its parts; each the whole width, cut by shares; or the parts side by side. */
export type StackArrange = "stacked" | "share" | "grouped";

/** How rows are ordered: as given (the default), or by total, largest first. Other is last either way. */
export type StackSort = "given" | "value";

/** Refuses two parts with one key: a part is found by its key in every row, its colour and its tooltip's column. */
function checkKeys(parts: readonly StackPart[]): void {
	const first = new Map<string, number>();
	for (const [i, part] of parts.entries()) {
		const before = first.get(keyOf(part));
		if (before !== undefined)
			throw new ChartInputError(
				`parts[${String(i)}].key`,
				`Expected a key no other part has; parts[${String(before)}] has "${keyOf(part)}".`,
			);
		first.set(keyOf(part), i);
	}
}

/**
 * The stack as it can be drawn: a list of values a row, none longer than the parts; a value
 * that is not a finite number is none, and one given as decimal text is written with every
 * digit.
 */
export function cleaned(data: StackData<ValueIn>, measure: Measure): StackData {
	const { rows, parts, values } = data;
	checkKeys(parts);
	if (values.length !== rows.length)
		throw new ChartInputError(
			"values",
			`Expected a list of values for each of the ${String(rows.length)} rows.`,
		);
	const read = values.map((row, r) => {
		if (row.length > parts.length)
			throw new ChartInputError(
				`values[${String(r)}]`,
				`Expected at most ${String(parts.length)} values, one a part.`,
			);
		return readValues(row, (v, p) => drawable(v, "values[#][#]", r, p), {
			measure,
			texts: data.texts?.[r],
		});
	});
	const texts = read.map((row, r) => row.texts ?? data.texts?.[r] ?? []);
	return { rows, parts, values: read.map((row) => row.values), texts };
}

/** A value as it is written: the host's own text for it, else the measure's. */
export const valueText = (
	data: StackData,
	at: { row: number; part: number; value: number },
	measure: Measure,
) => said(data.texts?.[at.row]?.[at.part]) ?? measure.text(at.value);
