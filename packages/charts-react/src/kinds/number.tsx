import { courseChart } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import {
	NumberTile as DashboardsNumber,
	headlineColumn,
	type TileRendererProps,
	toSeries,
} from "@derive-to/dashboards-react";
import { useMemo } from "react";
import { Chart } from "../Chart";
import { timeTableOf } from "../from-answer";
import { byKey, noValue, oneOf, type Plan } from "../plan-parts";
import { chartWords, selectOf } from "../tiles";

// A number tile: the dashboards' own, with the course of the value it shows large beside it,
// when that value comes by bucket with a whole range beside it. The number, its change and its
// drill stay the dashboards' (text a screen reader reads, a headline that sets itself smaller to
// fit); the course is a chart like any other, its marks found by pointer and keyboard, a column
// or a point opening its bucket's rows as a line tile's do.

/**
 * What the course draws: the column the number shows large, by bucket, as a table over time
 * (`timeTableOf`, the bucket still running marked as the answer marks it). Nothing when the
 * answer has no whole, no buckets, or no value to show large.
 */
export function coursePlan(props: TileRendererProps): Plan | undefined {
	const headline = headlineColumn(props);
	if (headline === undefined) return undefined;
	const drawn = toSeries(props.answer, props, props.slots);
	const series = drawn.series.filter((s) => s.column.id === headline.column.id);
	const timed = timeTableOf(drawn, {
		answer: props.answer,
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
	const { messages, locale, widget, drill } = props;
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
			{...select}
		/>
	);
}

/** A number, and beside it the course of the value it shows large, when it has one. */
export function NumberTile(props: TileRendererProps) {
	const { answer, slots, locale, messages, widget } = props;
	// The plan is made again only when the answer or how it reads changes, so its `draw` is stable.
	const plan = useMemo(
		() =>
			coursePlan({
				answer,
				messages,
				widget,
				...(slots === undefined ? {} : { slots }),
				...(locale === undefined ? {} : { locale }),
			}),
		[answer, slots, locale, messages, widget],
	);
	if (plan === undefined || plan.empty) return <DashboardsNumber {...props} />;
	return <DashboardsNumber {...props} course={<Course props={props} plan={plan} />} />;
}
