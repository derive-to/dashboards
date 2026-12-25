import { courseChart, type Env, type Measure, progressChart } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import {
	answerIds,
	NumberTile as DashboardsNumber,
	headlineColumn,
	type NumberTarget,
	numberTarget,
	type TileRendererProps,
	toSeries,
} from "@derive-to/dashboards-react";
import { useMemo } from "react";
import { chartValue } from "../answer-cells";
import { Chart } from "../Chart";
import { measureOf, timeTableOf, withoutColumn } from "../from-answer";
import { byKey, noValue, oneOf, type Plan } from "../plan-parts";
import { chartWords, selectOf } from "../tiles";

// A number tile: the dashboards' own, with the course of the value it shows large beside it,
// when that value comes by bucket with a whole range beside it. The number, its change and its
// drill stay the dashboards' (text a screen reader reads, a headline that sets itself smaller to
// fit); the course is a chart like any other, its marks found by pointer and keyboard, a column
// or a point opening its bucket's rows as a line tile's do.
//
// With a target (`display.target`) that the number fills toward, a ring stands in the course's
// place: a stat says one thing well, so the trend gives way. The dashboards write the line
// under the number ("72% of Goal 500"); the ring is drawn here, from the same reading of the
// two figures (`numberTarget`). Where nothing fills (an average, a target of zero or less, no
// value) there is no ring and the course stays.

/**
 * The answer without the column of the widget's target (`display.target`), unless that is the
 * column shown large: the target is what the number is read against, no value to draw, so it
 * is taken out before the series are read, as a level is (`toSeries` draws the calcs alone
 * when there are any, and a target is most often a calc).
 */
function withoutTarget(props: TileRendererProps, shown: string): TileRendererProps["answer"] {
	const { target } = displayOf("number", props.widget.display);
	const goal = target === undefined ? undefined : answerIds(props.widget)(target);
	return goal === undefined || goal === shown ? props.answer : withoutColumn(props.answer, goal);
}

/**
 * What the course draws: the column the number shows large, by bucket, as a table over time
 * (`timeTableOf`, the bucket still running marked as the answer marks it). Nothing when the
 * answer has no whole, no buckets, or no value to show large.
 */
export function coursePlan(props: TileRendererProps): Plan | undefined {
	const headline = headlineColumn(props);
	if (headline === undefined) return undefined;
	const answer = withoutTarget(props, headline.column.id);
	const drawn = toSeries(answer, props, props.slots);
	const series = drawn.series.filter((s) => s.column.id === headline.column.id);
	const timed = timeTableOf(drawn, {
		answer,
		format: props,
		series,
		zone: props.answer.receipt.calendar.timezone,
		// The widget's own colour for its measure, as a chart of it takes one (`display.colors`).
		colors: displayOf("number", props.widget.display).colors,
	});
	const [first] = timed?.data.series ?? [];
	if (timed === undefined || first === undefined) return undefined;
	const { data } = timed;
	const options = first.slot === undefined ? {} : { slot: first.slot };
	return {
		drawn,
		// The table under the course names it as the tile kind that draws it so: columns or a line.
		drew: first.measure.additive === false ? "line" : "bar",
		draw: (env) => courseChart(data, options, env),
		pointOf: byKey(timed.pointOf),
		...oneOf(series),
		notDrawn: [],
		points: data.x.buckets.length,
		empty: first.values.every((value) => noValue(value)),
	};
}

/** The course beside the number: a chart in the dashboards' course box, filling it. */
function Course({ props, plan }: { props: TileRendererProps; plan: Plan }) {
	const { messages, locale, percentPlaces, widget, drill } = props;
	const words = useMemo(() => chartWords(messages), [messages]);
	const select = useMemo(() => selectOf({ drill, messages }, plan), [drill, messages, plan]);
	return (
		<Chart
			draw={plan.draw}
			markKeys={false}
			words={words}
			caption={messages.chartTable({ title: widget.title, kind: plan.drew, points: plan.points })}
			noValue={messages.noValue}
			{...(locale === undefined ? {} : { locale })}
			{...(percentPlaces === undefined ? {} : { percentPlaces })}
			{...select}
		/>
	);
}

/**
 * What a ring beside the number is drawn of: the number and its target, as the measure of the
 * number's column reads them. It fills (the dashboards have read that it does); which way is
 * better comes with the column's measure, so past a limit its arc is the bad colour. None where
 * nothing fills.
 */
function ringOf(props: TileRendererProps): { target: NumberTarget; measure: Measure } | undefined {
	const target = numberTarget(props);
	if (target === undefined || !target.fills) return undefined;
	const { column } = target.value;
	// A share fills as an amount does: the dashboards say it fills, so the ring is drawn.
	return { target, measure: { ...measureOf(column, props), additive: true } };
}

/**
 * The ring beside the number: a chart in the course's box, a square of its height. Its tooltip
 * names the target by its own label.
 */
function Ring({
	props,
	ring,
}: {
	props: TileRendererProps;
	ring: { target: NumberTarget; measure: Measure };
}) {
	const { messages, locale, percentPlaces } = props;
	const { target, measure } = ring;
	const label = target.target.column.label;
	const words = useMemo(() => {
		const own = chartWords(messages);
		return { ...own, progress: { over: own.progress?.over ?? "over", goal: label } };
	}, [messages, label]);
	// Drawn anew only when what it reads changes.
	const draw = useMemo(() => {
		const given = { value: chartValue(target.value.cell), goal: chartValue(target.target.cell) };
		return (env: Env) => progressChart(given, { measure }, env);
	}, [target, measure]);
	return (
		<Chart
			draw={draw}
			markKeys={false}
			words={words}
			noValue={messages.noValue}
			{...(locale === undefined ? {} : { locale })}
			{...(percentPlaces === undefined ? {} : { percentPlaces })}
		/>
	);
}

/**
 * A number, and beside it the ring of its target when it fills toward one, else the course of
 * the value it shows large, when it has one.
 */
export function NumberTile(props: TileRendererProps) {
	const { answer, slots, locale, percentPlaces, messages, widget } = props;
	const ring = useMemo(
		() =>
			ringOf({
				answer,
				messages,
				widget,
				...(locale === undefined ? {} : { locale }),
				...(percentPlaces === undefined ? {} : { percentPlaces }),
			}),
		[answer, locale, percentPlaces, messages, widget],
	);
	// The plan is made again only when the answer or how it reads changes, so its `draw` is stable.
	const plan = useMemo(
		() =>
			coursePlan({
				answer,
				messages,
				widget,
				...(slots === undefined ? {} : { slots }),
				...(locale === undefined ? {} : { locale }),
				...(percentPlaces === undefined ? {} : { percentPlaces }),
			}),
		[answer, slots, locale, percentPlaces, messages, widget],
	);
	if (ring !== undefined)
		return <DashboardsNumber {...props} course={<Ring props={props} ring={ring} />} ring />;
	if (plan === undefined || plan.empty) return <DashboardsNumber {...props} />;
	return <DashboardsNumber {...props} course={<Course props={props} plan={plan} />} />;
}
