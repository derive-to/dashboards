import { densityChart } from "@derive-to/dashboards-charts";
import { roleOf } from "@derive-to/dashboards-core";
import { type Drawn, type TileRendererProps, valueColumns } from "@derive-to/dashboards-react";
import { fieldsOf } from "./answer-check";
import { answerSwarm } from "./answer-swarm";
import { COLUMNS } from "./columns-picture";
import { type From, withoutColumn } from "./from-answer";
import { byCategory } from "./plan-bars";
import { byKey, leftOut, noValue, type Plan } from "./plan-parts";
import { overTime } from "./plan-time";

// How a value is spread over many records, one group over another: a row of the answer is a
// record (the query groups by a key field, an account or a deal), its first value where it lies,
// and a second field the group it is in. It is read as a swarm is (`answerSwarm`), each record a
// point. A band of the chart is many records, so a click opens nothing. Values after the first
// are named under the chart. An answer the kind cannot read as records is drawn as a bar tile
// draws it, and named so: over time as columns (a density has no time axis), with no field to
// group by as bars.

/** Whether an answer is records: a key field and at most one group field, a value, no time bucket. */
const asRecords = (props: TileRendererProps) => {
	const fields = fieldsOf(props.answer).length;
	return (
		fields >= 1 &&
		fields <= 2 &&
		!props.answer.columns.some((column) => roleOf(column) === "time") &&
		valueColumns(props.answer.columns).length > 0
	);
};

/**
 * What the answer draws, with the values taken out of it left out of what it does not draw: a
 * group's split draws the first value alone, and names the rest, which the plan names itself.
 */
const besides = (drawn: Drawn, taken: readonly { id: string }[]): Drawn => ({
	...drawn,
	notDrawn: drawn.notDrawn.filter((column) => !taken.some((one) => one.id === column.id)),
});

/** The spread of the answer's first value over its records, by group. None for an answer read otherwise. */
function spreadOf(props: TileRendererProps, drawn: Drawn): Plan | undefined {
	if (!asRecords(props)) return undefined;
	const { answer, slots, locale, messages, timeZone } = props;
	const [value, ...rest] = valueColumns(answer.columns);
	if (value === undefined) return undefined;
	// Only the first value is spread: the others are taken out before the records are read.
	const own = rest.reduce((cut, column) => withoutColumn(cut, column.id), answer);
	const read = answerSwarm({ answer: own, slots, locale, messages, timeZone });
	const { points, measure } = read;
	return {
		drawn,
		drew: "density",
		draw: (env) => densityChart(points, { measure }, env),
		// A band is many records: it opens nothing, so there is neither a point nor a row behind it.
		pointOf: byKey(new Map()),
		notDrawn: leftOut(
			rest.map((column) => column.label),
			{ drawn: besides(drawn, rest), props },
		),
		points: points.length,
		// A record's value is a number or a decimal's own digits; one that is no finite number is none.
		empty: points.every((point) => typeof point.value !== "string" && noValue(point.value)),
	};
}

/**
 * A density tile's plan: how the records' values are spread, by group, where the answer is a
 * key field, an optional group field and a value; over time, columns; with no field, bars.
 */
export function spreadPlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	return (
		overTime(props, drawn, COLUMNS, from) ??
		spreadOf(props, drawn) ??
		byCategory(props, drawn, "density", from)
	);
}
