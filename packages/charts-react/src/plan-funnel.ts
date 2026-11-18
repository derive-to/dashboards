import { type FunnelStep, funnelChart } from "@derive-to/dashboards-charts";
import type { Drawn, Series, TileRendererProps } from "@derive-to/dashboards-react";
import { measureOf } from "./from-answer";
import { leftOut, type Plan } from "./plan-parts";
import { keyedPoints } from "./point-keys";

// A funnel: steps in order, each read against the first and the one before it. An answer says
// its steps one of two ways. With no field to group by, each of its values is a step, in the
// query's order ("Started", "Saw an offer", "Saved": three counts of one source). Grouped by
// one field, each group is a step, in the answer's order, and its first value is drawn.

/** A funnel's steps, and for each step's key the point and the series it is the value of. */
type Steps = {
	steps: FunnelStep[];
	at: ReadonlyMap<string, { point: number; series: Series }>;
	/** The series drawn, for what the tile leaves to the table. */
	drew: readonly Series[];
};

const numberAt = (drawn: Drawn, point: number, series: Series) => {
	const value = drawn.points[point]?.[series.key];
	return typeof value === "number" ? value : null;
};

/** Each value of the answer's one row as a step. */
function byMeasure(drawn: Drawn): Steps {
	const steps = drawn.series.map((s) => ({
		label: s.label,
		key: s.key,
		value: numberAt(drawn, 0, s),
	}));
	const at = new Map(drawn.series.map((s) => [s.key, { point: 0, series: s }] as const));
	return { steps, at, drew: drawn.series };
}

/** Each group of the answer as a step, by its first value. */
function byGroup(drawn: Drawn, first: Series): Steps {
	const keyed = keyedPoints(drawn);
	const steps = keyed.map(({ point, key, i }) => ({
		label: point.x,
		key,
		value: numberAt(drawn, i, first),
	}));
	const at = new Map(keyed.map(({ key, i }) => [key, { point: i, series: first }] as const));
	return { steps, at, drew: [first] };
}

/** Whether the answer is one row with no field to group by: its values are then the steps. */
const ungrouped = (props: TileRendererProps, drawn: Drawn) =>
	drawn.points.length === 1 && !drawn.split && props.answer.columns.length === drawn.series.length;

/** A funnel of the answer's steps. None for an answer with no value. */
export function funnelPlan(props: TileRendererProps, drawn: Drawn): Plan | undefined {
	const [first] = drawn.series;
	if (first === undefined) return undefined;
	const funnel = ungrouped(props, drawn) ? byMeasure(drawn) : byGroup(drawn, first);
	const measure = { ...measureOf(first.column, props), label: props.widget.title };
	const others = drawn.series.filter((s) => !funnel.drew.includes(s)).map((s) => s.label);
	const slot = first.slot === undefined ? {} : { slot: first.slot };
	return {
		drawn,
		drew: "funnel",
		draw: (env) => funnelChart(funnel.steps, { measure, ...slot }, env),
		pointOf: (stop) => funnel.at.get(stop.key)?.point,
		seriesOf: (_item, stop) => funnel.at.get(stop.key)?.series,
		notDrawn: leftOut(others, { drawn, props }),
		points: funnel.steps.length,
		empty: funnel.steps.every((step) => step.value === null),
	};
}
