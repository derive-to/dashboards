import { digitsOf, drawable, writtenOf } from "../data/clean";
import { readOrder } from "../data/digits";
import { ChartInputError } from "../data/input-error";
import { type Named, ranked } from "../data/rows";
import type { Measure, Reference, Value, ValueIn } from "../data/types";

// The rows of an interval chart before any is drawn: what a row is, cleaned and checked (a low
// above its high, or an estimate outside its interval, is no interval and is refused), the
// order the rows are drawn in, where a whole interval stands to the line it is judged by, and
// how a row's numbers are written. The span is how unsure the estimate is, so a row is judged
// by its whole interval, never by its estimate alone, and by its ends as they are written.

export type GivenInterval<V extends ValueIn = Value> = Named & {
	/** The estimate, and the two ends of the interval it lies in. */
	value: V;
	low: V;
	high: V;
	/** The rest of the rows, as one: it is put last. */
	other?: boolean;
};

type Field = "value" | "low" | "high";
export type IntervalRow = GivenInterval & {
	source?: GivenInterval<ValueIn>;
	texts?: Partial<Record<Field, string | undefined>>;
};

/** The exact field text when supplied, or the measure's text for its coordinate. */
export const fieldText = (row: IntervalRow, field: Field, value: number, text: Measure["text"]) =>
	row.texts?.[field] ?? text(value);

/** How the rows are put in order: as given, or by estimate, largest first. */
export type IntervalSort = "given" | "value";

/** What a row is read by: the measure, and the line its interval is judged by. */
export type Says = {
	measure: Measure;
	/** The line each interval is judged by: `{ value: 0, label: "No change" }`. */
	reference?: Reference | undefined;
};

/** Decimal endpoints compare as supplied. Computed floats allow one rounding step. */
function above(a: Exclude<ValueIn, null>, b: Exclude<ValueIn, null>) {
	if (typeof a === "number" && typeof b === "number")
		return a > b && a - b > Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
	return (
		readOrder(
			{ value: Number(a), digits: digitsOf(a) },
			{ value: Number(b), digits: digitsOf(b) },
		) > 0
	);
}

/** Why a complete interval is invalid. A missing end leaves the estimate unjudged. */
export function intervalIssue(row: GivenInterval<ValueIn>): string | undefined {
	const { value, low, high } = row;
	if (low === null || high === null) return undefined;
	if (above(low, high)) return "its low is above its high";
	if (value !== null && (above(low, value) || above(value, high)))
		return "its estimate is outside its interval";
	return undefined;
}

/** Read finite coordinates without throwing away the source decimals used for validation and text. */
export const cleaned = (rows: readonly GivenInterval<ValueIn>[], measure: Measure): IntervalRow[] =>
	rows.map((row, i) => {
		const value = drawable(row.value, "rows[#].value", i);
		const low = drawable(row.low, "rows[#].low", i);
		const high = drawable(row.high, "rows[#].high", i);
		const why = intervalIssue({
			...row,
			value: value === null ? null : row.value,
			low: low === null ? null : row.low,
			high: high === null ? null : row.high,
		});
		if (why !== undefined)
			throw new ChartInputError(
				`rows[${String(i)}]`,
				`Expected low ≤ value ≤ high: ${why} (${String(row.low)}, ${String(row.value)}, ${String(row.high)}).`,
			);
		const texts = {
			value: writtenOf(row.value, measure),
			low: writtenOf(row.low, measure),
			high: writtenOf(row.high, measure),
		};
		return { ...row, value, low, high, source: row, texts };
	});

/**
 * The rows in drawing order: as given, or by estimate, largest first, rows with none after
 * them. Other is last either way.
 */
export const ordered = (rows: readonly IntervalRow[], sort: IntervalSort): IntervalRow[] =>
	ranked(rows, {
		value: (row) => row.value,
		given: sort === "given",
		last: (row) => row.other === true,
	});

/** Whether any row has an estimate: a dot to draw. */
export const anyValue = (rows: readonly IntervalRow[]) => rows.some((row) => row.value !== null);

/** A row's estimate and both ends of its interval; nothing when it lacks any of the three. */
export function wholeOf(row: IntervalRow) {
	const { value, low, high } = row;
	return value === null || low === null || high === null ? undefined : { value, low, high };
}

/** How many rows have no estimate (no mark at all), and how many have one and no whole interval (a dot alone). */
export const missingOf = (rows: readonly IntervalRow[]) => ({
	value: rows.filter((row) => row.value === null).length,
	interval: rows.filter((row) => row.value !== null && wholeOf(row) === undefined).length,
});

/** Every value the scale is made for: each estimate, each whole interval's ends, and the line. */
export const scaled = (rows: readonly IntervalRow[], says: Says): number[] => [
	...rows.flatMap((row) => {
		const whole = wholeOf(row);
		if (whole !== undefined) return [whole.value, whole.low, whole.high];
		return row.value === null ? [] : [row.value];
	}),
	...(says.reference === undefined ? [] : [says.reference.value]),
];

/** Where a whole interval stands to the line: clear above it, clear below it, or across it. */
export type Side = -1 | 0 | 1;

/**
 * Where a row's whole interval stands to the line it is judged by, as its ends are written: 1
 * when its low is above the line, -1 when its high is below it, 0 when it crosses the line. An
 * end that is on the line, or reads as the line does, is not clear of it. Nothing for a chart
 * with no line, and for a row with no whole interval, which is not judged.
 */
export function sideOf(row: IntervalRow, says: Says): Side | undefined {
	const whole = wholeOf(row);
	if (says.reference === undefined || whole === undefined) return undefined;
	const { value } = says.reference;
	const { text } = says.measure;
	const compare = (field: "low" | "high") => {
		if (fieldText(row, field, whole[field], text) === text(value)) return 0;
		return readOrder(
			{ value: whole[field], digits: digitsOf(row.source?.[field] ?? null) },
			{ value },
		);
	};
	if (compare("low") > 0) return 1;
	return compare("high") < 0 ? -1 : 0;
}

/** Which numbers the rows write after their marks: the estimate and its interval, the estimate alone, or none. */
export type Written = "both" | "value" | "none";

/** How a row's numbers are written: which of them, by the measure's text, a span by the host's words for one. */
export type Writes = {
	written: Written;
	text: (value: number) => string;
	range: (from: string, to: string) => string;
};

/**
 * A row's numbers as they are written after its marks: its estimate, and after it its interval
 * in brackets (" (1.1% to 7.3%)") when the row has one and the chart writes them. Nothing for a
 * row with no estimate, or a chart that writes none.
 */
export function numbersOf(
	row: IntervalRow,
	writes: Writes,
): { value: string; span: string } | undefined {
	if (row.value === null || writes.written === "none") return undefined;
	const whole = writes.written === "both" ? wholeOf(row) : undefined;
	const { text } = writes;
	return {
		value: fieldText(row, "value", row.value, text),
		span:
			whole === undefined
				? ""
				: ` (${writes.range(fieldText(row, "low", whole.low, text), fieldText(row, "high", whole.high, text))})`,
	};
}
