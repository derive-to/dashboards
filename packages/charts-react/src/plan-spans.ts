import {
	type IntervalRow,
	intervalChart,
	type Reference,
	type Value,
} from "@derive-to/dashboards-charts";
import {
	type DisplayOf,
	displayOf,
	type ResultCell,
	type ResultColumn,
	roleOf,
} from "@derive-to/dashboards-core";
import {
	answerIds,
	type Drawn,
	isValue,
	plotValue,
	type TileRendererProps,
} from "@derive-to/dashboards-react";
import { fieldsOf } from "./answer-check";
import { COLUMNS } from "./columns-picture";
import { type From, levelIn, measureOf, oneScale, onScaleOf } from "./from-answer";
import { byCategory } from "./plan-bars";
import { byKey, leftOut, noValue, type Plan } from "./plan-parts";
import { overTime, withNotes } from "./plan-time";
import { keyedPoints } from "./point-keys";
import { namedFew } from "./words";

// An interval chart of an answer: each value of one field an estimate on the span from its low
// to its high. The widget names which of its query's values are the low and the high
// (`display.low`, `display.high`); the estimate is the first other value, in the query's order
// (its measures, then its calcs). It may name a line every interval is judged by
// (`display.reference`): a value that is the same in every row (a calc of a constant), whose
// label names the line; one that differs between rows, or is in another unit, is no line, and
// the tile says so. What the span is (`display.intervalLabel`, "95% interval") is said under the
// chart; without it the span is named by its two ends. A row whose low is above its high, or
// whose estimate is outside its interval, has no interval to draw: it is left out and named.
// A row is one row of the answer, which a click opens. An answer of another shape is drawn as
// a bar tile draws it, and the tile says what an interval chart needs.

/** What an answer is read as for an interval chart: its estimate, the two ends, and the line. */
type Spans = {
	value: ResultColumn;
	low: ResultColumn;
	high: ResultColumn;
	intervalLabel: string;
	reference: Reference | undefined;
	/** What the tile says of a line it was asked for and does not draw. */
	notes: readonly string[];
	/** The values of the answer the chart does not draw. */
	unused: readonly string[];
};

/** Why an answer is no interval chart, as the tile says it under the bars it draws instead. */
const NEEDS = {
	one: "An interval chart needs one field to group by",
	ends: "An interval chart needs a low and a high: pick them in the tile's options",
	found: "An interval chart's low and high must be values of its query",
	value: "An interval chart needs an estimate besides its low and its high",
	unit: "An interval chart's low and high must be in its estimate's unit",
	time: "An interval chart has no time axis: it reads each estimate over the whole period",
} as const;

/** A value column of the answer a widget's option names, by the query's name or the answer's id. */
function namedColumn(props: TileRendererProps, name: string | undefined): ResultColumn | undefined {
	const id = name === undefined ? undefined : answerIds(props.widget)(name);
	return props.answer.columns.find((column) => column.id === id && isValue(column));
}

/**
 * The line every interval is judged by, of the value the widget names: none when it names none;
 * left out, with what the tile says of it, where the value is not one in every row or is in
 * another unit than the estimates, for a line is a place on their own scale.
 */
function lineOf(
	props: TileRendererProps,
	value: ResultColumn,
	name: string | undefined,
): { reference?: Reference; notes: string[] } {
	if (name === undefined) return { notes: [] };
	const id = answerIds(props.widget)(name);
	const read = levelIn(props.answer, id);
	const label = props.answer.columns.find((column) => column.id === id)?.label ?? name;
	const not = (why: string) => ({ notes: [`No line is drawn at ${label}: ${why}.`] });
	if ("why" in read) return not(read.why);
	if (!onScaleOf(read.column, value)) return not("it is in another unit than the estimates");
	return { reference: { value: read.value, label }, notes: [] };
}

/** The ends the widget names, as columns of the answer; why there are none. */
function endsOf(
	props: TileRendererProps,
): { low: ResultColumn; high: ResultColumn; display: DisplayOf<"interval"> } | { why: string } {
	const display = displayOf("interval", props.widget.display);
	if (display.low === undefined || display.high === undefined) return { why: NEEDS.ends };
	const low = namedColumn(props, display.low);
	const high = namedColumn(props, display.high);
	if (low === undefined || high === undefined) return { why: NEEDS.found };
	return { low, high, display };
}

/** How an answer is read as an interval chart, or why it is none. */
function spansOf(props: TileRendererProps): Spans | { why: string } {
	const { answer, messages } = props;
	if (fieldsOf(answer).length !== 1) return { why: NEEDS.one };
	const ends = endsOf(props);
	if ("why" in ends) return ends;
	const { low, high, display } = ends;
	const line = namedColumn(props, display.reference);
	const taken = new Set([low, high, line]);
	const values = answer.columns.filter((column) => isValue(column));
	const value = values.find((column) => !taken.has(column));
	if (value === undefined) return { why: NEEDS.value };
	if (!oneScale(low, value) || !oneScale(high, value)) return { why: NEEDS.unit };
	const { reference, notes } = lineOf(props, value, display.reference);
	const own = display.intervalLabel?.trim() ?? "";
	return {
		value,
		low,
		high,
		intervalLabel: own === "" ? messages.drillRange(low.label, high.label) : own,
		reference,
		notes,
		unused: values
			.filter((column) => column !== value && !taken.has(column))
			.map((column) => column.label),
	};
}

/**
 * How far past its interval's end an estimate may lie, as a share of its own size, and still be
 * on it: the interval chart's own allowance for a float's rounding, which refuses past it.
 */
const ROUNDING = 1e-9;

/** Whether one number is above another by more than a float's rounding, as the chart reads it. */
const above = (a: number, b: number) =>
	a > b && a - b > ROUNDING * Math.max(Math.abs(a), Math.abs(b));

/**
 * Why a row's numbers make no interval, as the interval chart refuses them: its low above its
 * high, or its estimate outside the two. None for a row with no low or no high, which the chart
 * draws as its estimate alone.
 */
function brokenOf(row: IntervalRow<Value>): string | undefined {
	const { value, low, high } = row;
	if (low === null || high === null) return undefined;
	if (above(low, high)) return "its low is above its high";
	return value !== null && (above(low, value) || above(value, high))
		? "its estimate is outside its interval"
		: undefined;
}

/** What the tile says of the rows it leaves out because their numbers make no interval. */
function brokenNote(broken: readonly string[], props: TileRendererProps): string[] {
	if (broken.length === 0) return [];
	return [
		`Not drawn, as their numbers make no interval: ${namedFew(broken, props.messages).join(", ")}.`,
	];
}

/** The rows of an interval chart, the rows of the answer they open, and the rows left out. */
function rowsOf(props: TileRendererProps, drawn: Drawn, spans: Spans) {
	const { columns, rows: answerRows } = props.answer;
	const place = (column: ResultColumn) => columns.indexOf(column);
	const read = (cells: readonly ResultCell[], column: ResultColumn) =>
		plotValue(cells[place(column)] ?? null);
	const rowsAt = new Map<string, number>();
	const broken: string[] = [];
	const rows = keyedPoints(drawn).flatMap(({ point, i, key }): IntervalRow<Value>[] => {
		const at = drawn.rowAt(i, "*");
		const cells = at === undefined ? undefined : answerRows[at];
		if (at === undefined || cells === undefined) return [];
		const row: IntervalRow<Value> = {
			key,
			label: point.x,
			value: read(cells, spans.value),
			low: read(cells, spans.low),
			high: read(cells, spans.high),
			...(drawn.isOther(i) ? { other: true } : {}),
		};
		const why = brokenOf(row);
		if (why !== undefined) {
			broken.push(`${point.x} (${why})`);
			return [];
		}
		rowsAt.set(key, at);
		return [row];
	});
	return { rows, rowsAt, broken };
}

/** An interval chart of the answer's rows, read as `spansOf` reads them. */
function intervalOf(props: TileRendererProps, drawn: Drawn, spans: Spans): Plan {
	const { rows, rowsAt, broken } = rowsOf(props, drawn, spans);
	const options = {
		measure: measureOf(spans.value, props),
		intervalLabel: spans.intervalLabel,
		...(spans.reference === undefined ? {} : { reference: spans.reference }),
	};
	const notes = [...spans.notes, ...brokenNote(broken, props)];
	return {
		drawn,
		drew: "interval",
		lying: true,
		draw: (env) => withNotes(intervalChart(rows, options, env), notes),
		// A row opens its own row of the answer; it is no point of a series.
		pointOf: byKey(new Map()),
		rowAt: (stop) => rowsAt.get(stop.key),
		entry: spans.value.id,
		notDrawn: leftOut(spans.unused, { drawn, props }),
		points: rows.length,
		empty: rows.every((row) => noValue(row.value)),
	};
}

/** A plan drawn instead of an interval chart, with what the tile says of why under it. */
const instead = (plan: Plan | undefined, why: string): Plan | undefined =>
	plan === undefined
		? undefined
		: { ...plan, draw: (env, how) => withNotes(plan.draw(env, how), [`${why}.`]) };

/** Whether the answer has a time bucket: an interval chart has no time axis. */
const timed = (props: TileRendererProps) =>
	props.answer.columns.some((column) => roleOf(column) === "time");

/**
 * An interval tile's plan: each estimate on its interval, where the answer is one field and the
 * values the widget names; over time, columns; any other shape, bars. Each picture drawn
 * instead says what an interval chart needs.
 */
export function spansPlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	if (timed(props))
		return instead(
			overTime(props, drawn, COLUMNS, from) ?? byCategory(props, drawn, "interval", from),
			NEEDS.time,
		);
	const spans = spansOf(props);
	if ("why" in spans) return instead(byCategory(props, drawn, "interval", from), spans.why);
	return intervalOf(props, drawn, spans);
}
