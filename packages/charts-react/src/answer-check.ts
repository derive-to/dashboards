import {
	ChartInputError,
	checkLocale,
	type HoverItem,
	type HoverStop,
} from "@derive-to/dashboards-charts";
import {
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { type CellFormat, formatCell, splitKey, valueColumns } from "@derive-to/dashboards-react";

// What a reader of a tile's answer checks before it reads: that it was given an answer, with
// columns and rows; that a column is one; and, for a kind of a fixed shape, that the answer has
// the fields and values the kind draws. Each refusal is the charts' own `ChartInputError`,
// naming what is missing and what there is, as a chart's own refusals do.

/** What a reader reads of a tile's answer. */
export type Answer = Pick<TileAnswer, "columns" | "rows" | "time">;

/**
 * The answer's row behind a value a host selects, for `drill.open` and `drill.props`: a stop,
 * and the item of it the pointer or the keyboard chose, as `<Chart onSelect>` gives them. None
 * for a value no one row stands behind (a whole bar of a stack, a flow's node, an Other the
 * chart made, a dot that holds several points).
 */
export type RowAt = (stop: HoverStop, item?: HoverItem) => number | undefined;

/** What a value is, said in a refusal: "undefined", "a list", "an object", "text". */
function what(value: unknown): string {
	if (value === null || value === undefined) return String(value);
	if (Array.isArray(value)) return "a list";
	if (typeof value === "object") return "an object";
	return typeof value === "string" ? "text" : `a ${typeof value}`;
}

/** A field of a value a host passed, unchecked: none when the value is no object. */
function fieldOf(value: unknown, key: string): unknown {
	if (typeof value !== "object" || value === null) return undefined;
	// Read as unknown, so nothing is trusted of it before it is checked.
	const field: unknown = Reflect.get(value, key);
	return field;
}

/**
 * Refuses what a reader cannot read: what is not a tile's answer (`checkAnswer`), and a locale
 * that is none, as a chart's `measure` refuses it (`checkLocale`): "en_US" is refused at `locale`
 * with the form to write it in, never the platform's RangeError from the first value written.
 */
export function checkRead(answer: unknown, format: CellFormat): asserts answer is Answer {
	checkAnswer(answer);
	checkLocale(format.locale);
}

/**
 * Refuses what is not a tile's answer: a value that is no object, or one whose columns or rows
 * are not lists, or whose rows are not lists of cells.
 */
function checkAnswer(answer: unknown): asserts answer is Answer {
	if (typeof answer !== "object" || answer === null || Array.isArray(answer))
		throw new ChartInputError(
			"answer",
			`Expected a tile's answer (a renderer's \`answer\`), with columns and rows; got ${what(answer)}.`,
		);
	const columns = fieldOf(answer, "columns");
	const rows = fieldOf(answer, "rows");
	if (!Array.isArray(columns))
		throw new ChartInputError(
			"answer.columns",
			`Expected a list of columns; got ${what(columns)}.`,
		);
	if (!Array.isArray(rows))
		throw new ChartInputError("answer.rows", `Expected a list of rows; got ${what(rows)}.`);
	for (const [i, column] of columns.entries()) checkColumn(column, `answer.columns[${String(i)}]`);
	const bad = rows.findIndex((row) => !Array.isArray(row));
	if (bad !== -1)
		throw new ChartInputError(
			`answer.rows[${String(bad)}]`,
			`Expected a list of cells, one a column; got ${what(rows[bad])}.`,
		);
}

/** Refuses what is not a column of an answer: one with an id, a label and a type, each text. */
export function checkColumn(column: unknown, field = "column"): asserts column is ResultColumn {
	const missing = ["id", "label", "type"].filter((key) => typeof fieldOf(column, key) !== "string");
	if (missing.length === 0) return;
	const given = typeof column === "object" && column !== null && !Array.isArray(column);
	throw new ChartInputError(
		field,
		`Expected a column of the answer (one of \`answer.columns\`); ${given ? `got one with no ${missing.join(" and no ")}` : `got ${what(column)}`}.`,
	);
}

/** Whether a column is a value (a measure or a calc), not a field the rows are grouped by. */
const isValue = (column: ResultColumn) => ["measure", "calc"].includes(roleOf(column));

/** The fields an answer's rows are grouped by, in the order of its columns: the time bucket and the dimensions. */
export const fieldsOf = (answer: Answer): ResultColumn[] =>
	answer.columns.filter((column) => !isValue(column));

/** An answer's columns as a refusal names them: "Status (dimension), Tasks (measure)". */
const named = (answer: Answer) =>
	answer.columns.length === 0
		? "no columns"
		: answer.columns.map((column) => `${column.label} (${roleOf(column)})`).join(", ");

/** The shape a kind reads an answer in: how many fields and values it takes, and what it reads each as. */
export type Shape = {
	fields: readonly [least: number, most: number];
	values: readonly [least: number, most: number];
	/** What it expects, said in a refusal: "two fields to group by (...) and one value". */
	expected: string;
};

/**
 * The answer's fields and values, when they are as many as the kind takes; else a refusal at
 * `answer.columns` that says what the kind expects and what the answer has.
 */
export function shapeOf(
	answer: Answer,
	shape: Shape,
): { fields: ResultColumn[]; values: [ResultColumn, ...ResultColumn[]] } {
	const fields = fieldsOf(answer);
	const [first, ...rest] = valueColumns(answer.columns);
	const within = (count: number, [least, most]: readonly [number, number]) =>
		count >= least && count <= most;
	const values = first === undefined ? 0 : rest.length + 1;
	if (first !== undefined && within(fields.length, shape.fields) && within(values, shape.values))
		return { fields, values: [first, ...rest] };
	throw new ChartInputError(
		"answer.columns",
		`Expected ${shape.expected}; the answer has ${named(answer)}.`,
	);
}

/** How a refusal of two rows for one pair says the pair: what it expects, and what the first row gives. */
export type Pairs = { expected: string; first: (one: string, other: string) => string };

/**
 * Refuses an answer with two rows for one pair of values of its two fields (a join that fans
 * out), at the second row, naming the first and the pair as the tile names it: read as one, one
 * row's value would be drawn and the other's dropped in silence, and a pair is what a stack's
 * segment or a flow's path is, so it names one row.
 */
export function refuseRepeats(
	answer: Answer,
	at: { fields: readonly ResultColumn[]; pairs: Pairs; format: CellFormat },
): void {
	const [one, other] = at.fields.map((column) => answer.columns.indexOf(column));
	const first = new Map<string, number>();
	for (const [i, row] of answer.rows.entries()) {
		const pair: [ResultCell, ResultCell] = [row[one ?? -1] ?? null, row[other ?? -1] ?? null];
		const key = splitKey(pair);
		const before = first.get(key);
		if (before !== undefined) {
			const said = at.pairs.first(
				formatCell(pair[0], at.fields[0], at.format),
				formatCell(pair[1], at.fields[1], at.format),
			);
			throw new ChartInputError(
				`answer.rows[${String(i)}]`,
				`Expected ${at.pairs.expected}; answer.rows[${String(before)}] ${said}.`,
			);
		}
		first.set(key, i);
	}
}
