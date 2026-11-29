import {
	type DumbbellRow,
	type Measure,
	slopeChart,
	type Value,
} from "@derive-to/dashboards-charts";
import { type ResultCell, type ResultColumn, roleOf } from "@derive-to/dashboards-core";
import {
	beforeOf,
	type Drawn,
	formatPeriod,
	plotValue,
	type TileRendererProps,
	valueColumns,
} from "@derive-to/dashboards-react";
import { fieldsOf } from "./answer-check";
import { COLUMNS } from "./columns-picture";
import { type From, measureOf, oneScale, pointsIn } from "./from-answer";
import { byCategory } from "./plan-bars";
import { byKey, leftOut, noValue, type Plan } from "./plan-parts";
import { overTime, withNotes } from "./plan-time";
import { keyedPoints } from "./point-keys";

// A slope chart of an answer: each value of one field with a value then and a value now, the
// order then on the left and the order now on the right. An answer gives the two one of two
// ways. With one value and a period to compare with (`time.compare`), then is the comparison
// period's row of the group (found as the table finds it, `beforeOf`) and now is the group's
// own, each end named by its period's dates as the drill's change names them. With two values
// in one unit, the first is then and the second now, each end named by its value. The engine
// keeps only this period's groups in a comparison, so a group that was there only before is
// not in the answer, and is not drawn. A row is one row of the answer, which a click opens.
// Where a limit cut the rows (an Other, a truncated answer, a query's own limit), the places are
// among the rows shown, and the tile says so. An answer of another shape is drawn as a bar tile
// draws it, and the tile says what a slope chart needs.

/** What a slope chart's rows are read as: their two ends, how each is named, and what is left. */
type Pairs = {
	/** Each row's value then and now, from its cells and its row in the period before. */
	ends: (cells: readonly ResultCell[]) => { from: number | null; to: number | null };
	fromLabel: string;
	toLabel: string;
	/** The column the values are read by, and the one the drill is told a row is of. */
	column: ResultColumn;
	entry: string;
	measure: Measure;
	/** The values of the answer the chart does not draw. */
	unused: readonly string[];
};

/** Why an answer is no slope chart, as the tile says it under the bars it draws instead. */
const NEEDS = {
	one: "A slope chart needs one field to group by",
	two: "A slope chart needs a period to compare with, or two values: then and now",
	unit: "A slope chart's two values must be in one unit",
} as const;

/** The value at a column of a row's cells, as a chart draws it. */
const cellAt = (cells: readonly ResultCell[] | undefined, at: number) =>
	cells === undefined ? null : plotValue(cells[at] ?? null);

/**
 * The two periods' names, as the drill's change names them: each by its dates, or "Before" and
 * "Now" where a range is not known.
 */
function periodsOf(props: TileRendererProps) {
	const { answer, messages } = props;
	const zone = answer.receipt.calendar.timezone;
	const before = answer.compare?.range;
	const now = answer.receipt.range;
	return {
		fromLabel:
			before === undefined
				? (messages.drillBeforeHead ?? "Before")
				: formatPeriod(before, props, zone),
		toLabel: now === undefined ? (messages.drillNowHead ?? "Now") : formatPeriod(now, props, zone),
	};
}

/** One value against the period before: then is the comparison period's row of the group. */
function compared(props: TileRendererProps, value: ResultColumn): Pairs | undefined {
	const { answer } = props;
	const before = answer.compare === undefined ? undefined : beforeOf(answer);
	if (before === undefined) return undefined;
	const at = answer.columns.indexOf(value);
	return {
		ends: (cells) => ({ from: cellAt(before(cells), at), to: cellAt(cells, at) }),
		...periodsOf(props),
		column: value,
		entry: value.id,
		measure: measureOf(value, props),
		unused: [],
	};
}

/**
 * Two values of one unit: the first then, the second now, each named by its own label; the
 * measure is named by the tile, as a funnel's steps of separate values are.
 */
function paired(
	props: TileRendererProps,
	values: readonly [ResultColumn, ResultColumn, ...ResultColumn[]],
): Pairs {
	const [then, now, ...rest] = values;
	const [from, to] = [then, now].map((column) => props.answer.columns.indexOf(column));
	return {
		ends: (cells) => ({ from: cellAt(cells, from ?? -1), to: cellAt(cells, to ?? -1) }),
		fromLabel: then.label,
		toLabel: now.label,
		column: now,
		entry: now.id,
		measure: { ...measureOf(now, props), label: props.widget.title },
		unused: rest.map((column) => column.label),
	};
}

/** How an answer is read as a slope chart's rows, or why it is none. */
function pairsOf(props: TileRendererProps): Pairs | { why: string } {
	const { answer } = props;
	if (fieldsOf(answer).length !== 1) return { why: NEEDS.one };
	const [first, second, ...rest] = valueColumns(answer.columns);
	if (first === undefined) return { why: NEEDS.two };
	if (second === undefined) return compared(props, first) ?? { why: NEEDS.two };
	if (!oneScale(first, second)) return { why: NEEDS.unit };
	return paired(props, [first, second, ...rest]);
}

/**
 * Whether the rows shown are not every group: an Other a limit folded, an answer cut at the row
 * cap, or a query with a limit of its own (of its rows, or of its field's values).
 */
function limited(props: TileRendererProps, drawn: Drawn): boolean {
	const query = props.widget.queries["main"];
	const cut = (query?.dimensions ?? []).some((d) => d.limit !== undefined);
	return (
		props.answer.status === "truncated" ||
		query?.limit !== undefined ||
		cut ||
		drawn.points.some((_point, i) => drawn.isOther(i))
	);
}

/** What the tile says under a slope chart whose rows a limit cut: places are among those shown. */
const AMONG = "Places are counted among the rows shown, not among every one.";

/** A slope chart of the answer's rows, read as `pairsOf` reads them. */
function slopeOf(props: TileRendererProps, drawn: Drawn, pairs: Pairs): Plan {
	const keyed = keyedPoints(drawn);
	const rowsAt = new Map<string, number>();
	const rows = keyed.flatMap(({ point, i, key }): DumbbellRow<Value>[] => {
		const at = drawn.rowAt(i, "*");
		const cells = at === undefined ? undefined : props.answer.rows[at];
		if (at === undefined || cells === undefined) return [];
		rowsAt.set(key, at);
		const other = drawn.isOther(i) ? { other: true } : {};
		return [{ key, label: point.x, ...pairs.ends(cells), ...other }];
	});
	const points = pointsIn(pairs.column, props);
	const options = {
		measure: pairs.measure,
		fromLabel: pairs.fromLabel,
		toLabel: pairs.toLabel,
		...(points === undefined || pairs.measure.share !== true ? {} : { points }),
	};
	const notes = limited(props, drawn) ? [AMONG] : [];
	return {
		drawn,
		drew: "slope",
		lying: true,
		draw: (env) => withNotes(slopeChart(rows, options, env), notes),
		// A row opens its own row of the answer; it is no point of a series.
		pointOf: byKey(new Map()),
		rowAt: (stop) => rowsAt.get(stop.key),
		entry: pairs.entry,
		notDrawn: leftOut(pairs.unused, { drawn, props }),
		points: rows.length,
		empty: rows.every((row) => noValue(row.from) && noValue(row.to)),
	};
}

/** A plan drawn instead of a slope chart, with what the tile says of why under it. */
const instead = (plan: Plan | undefined, why: string): Plan | undefined =>
	plan === undefined
		? undefined
		: { ...plan, draw: (env, how) => withNotes(plan.draw(env, how), [`${why}.`]) };

/** Whether the answer has a time bucket: a slope chart has no time axis. */
const timed = (props: TileRendererProps) =>
	props.answer.columns.some((column) => roleOf(column) === "time");

/**
 * A slope tile's plan: the order then and the order now, where the answer is one field and one
 * value against the period before, or two values; over time, columns; any other shape, bars.
 * Each picture drawn instead says what a slope chart needs.
 */
export function pairsPlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	if (timed(props))
		return instead(
			overTime(props, drawn, COLUMNS, from) ?? byCategory(props, drawn, "slope", from),
			"A slope chart has no time axis: it compares two periods as wholes",
		);
	const pairs = pairsOf(props);
	if ("why" in pairs) return instead(byCategory(props, drawn, "slope", from), pairs.why);
	return slopeOf(props, drawn, pairs);
}
