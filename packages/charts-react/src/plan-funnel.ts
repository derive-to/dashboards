import { barChart, type FunnelStep, funnelChart, type Value } from "@derive-to/dashboards-charts";
import {
	type Drawn,
	isValue,
	pointText,
	type Series,
	type TileRendererProps,
} from "@derive-to/dashboards-react";
import { COLUMNS } from "./columns-picture";
import { type From, measureOf } from "./from-answer";
import { leftOut, noValue, type Plan } from "./plan-parts";
import { instead, overTime } from "./plan-time";
import { keyedPoints } from "./point-keys";

// A funnel: steps in order, each read against the first and the one before it. An answer says
// its steps one of two ways. With no field to group by, each of its values is a step, in the
// query's order ("Started", "Saw an offer", "Saved": three counts of one source). Grouped by
// one field, each group is a step, in the answer's order, and its first value is drawn. Every
// step is written as the answer writes its cell.

/** A funnel's steps, and for each step's key the point and the series it is the value of. */
type Steps = {
	steps: FunnelStep<Value>[];
	at: ReadonlyMap<string, { point: number; series: Series }>;
	/** The series drawn, for what the tile leaves to the table. */
	drew: readonly Series[];
};

type Of = { drawn: Drawn; from: From };

/** A step: its name, its value, and the answer's own text for it, so an exact amount keeps every digit. */
function stepOf(
	named: { label: string; key: string },
	at: { point: number; series: Series },
	of: Of,
) {
	const value = of.drawn.points[at.point]?.[at.series.key];
	const text = pointText(of.from.answer, of.drawn, at, of.from.format);
	const step: FunnelStep<Value> = { ...named, value: typeof value === "number" ? value : null };
	return text === undefined ? step : { ...step, text };
}

/**
 * Each value of the answer's one row as a step, of those read in the first value's unit: a
 * count is not a step of amounts, and an amount is no share of a count.
 */
function byMeasure(first: Series, of: Of): Steps {
	const drew = of.drawn.series.filter((s) => s.axis === first.axis);
	const steps = drew.map((s) =>
		stepOf({ label: s.label, key: s.key }, { point: 0, series: s }, of),
	);
	return { steps, at: new Map(drew.map((s) => [s.key, { point: 0, series: s }] as const)), drew };
}

/** Each group of the answer as a step, by its first value. */
function byGroup(first: Series, of: Of): Steps {
	const keyed = keyedPoints(of.drawn);
	const steps = keyed.map(({ point, key, i }) =>
		stepOf({ label: point.x, key }, { point: i, series: first }, of),
	);
	const at = new Map(keyed.map(({ key, i }) => [key, { point: i, series: first }] as const));
	return { steps, at, drew: [first] };
}

/** Rising steps cannot describe the people continuing from an earlier step. */
function needsBars(steps: readonly FunnelStep<Value>[]): boolean {
	let previous = Number.POSITIVE_INFINITY;
	for (const { value } of steps) {
		if (value === null) continue;
		if (value < 0 || value > previous) return true;
		previous = value;
	}
	return false;
}

/** Whether the answer is one row with no field to group by: its values are then the steps. */
const ungrouped = (props: TileRendererProps, drawn: Drawn) =>
	drawn.points.length === 1 && props.answer.columns.every((column) => isValue(column));

/**
 * A funnel of the answer's steps. None for an answer with no value. An answer over time is
 * columns over time: a funnel has no time axis. Steps one of which is below zero are bars in
 * the steps' order: fewer than none cannot have gone on, and a funnel would have no bar and no
 * number for it, where the bars keep the number in sight. Steps of a value that does not add up
 * (a median, an average, a rate) are no cohort narrowing step by step: they are bars, said so,
 * never a funnel of shares "of all".
 */
export function funnelPlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	const [first] = drawn.series;
	if (first === undefined) return undefined;
	const timed = overTime(props, drawn, COLUMNS, from);
	if (timed !== undefined) return timed;
	const steps = ungrouped(props, drawn)
		? byMeasure(first, { drawn, from })
		: byGroup(first, { drawn, from });
	const own = measureOf(first.column, props);
	// Steps that are separate values are of what the widget is of; a group's are of their measure.
	const measure = steps.drew.length > 1 ? { ...own, label: props.widget.title } : own;
	const others = drawn.series.filter((s) => !steps.drew.includes(s)).map((s) => s.label);
	const slot = first.slot === undefined ? {} : { slot: first.slot };
	const cohort = own.additive !== false;
	const bars = !cohort || needsBars(steps.steps);
	const plan: Plan = {
		drawn,
		drew: bars ? "bar" : "funnel",
		lying: true,
		draw: (env) =>
			bars
				? barChart(steps.steps, { measure, ...(cohort ? { sort: "given" } : {}), ...slot }, env)
				: funnelChart(steps.steps, { measure, ...slot }, env),
		pointOf: (stop) => steps.at.get(stop.key)?.point,
		seriesOf: (_item, stop) => steps.at.get(stop.key)?.series,
		notDrawn: leftOut(others, { drawn, props }),
		points: steps.steps.length,
		empty: steps.steps.every((step) => noValue(step.value)),
	};
	return cohort
		? plan
		: instead(
				plan,
				"A funnel needs counts that narrow step by step: these values are compared as bars",
			);
}
