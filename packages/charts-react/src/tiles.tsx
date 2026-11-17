import { ENGLISH, type Words } from "@derive-to/dashboards-charts";
import type { Messages, TileRendererProps } from "@derive-to/dashboards-react";
import { useMemo } from "react";
import { Chart } from "./Chart";
import { type Kind, type Plan, planOf } from "./plan";

// Line and bar tiles for Derive Dashboards, drawn by the charts package. Over time, a line tile
// draws lines and a bar tile columns; when the x axis is a category, both draw bars. What a
// chart does not draw is named under it. A click, or Enter on the stop the keyboard is on, opens
// the row behind it.

/** A click opens the row behind a stop when the chart draws one series. */
function selectOf(props: TileRendererProps, plan: Plan) {
	const { drill } = props;
	const { opens } = plan;
	if (drill === undefined || opens === undefined) return {};
	return {
		onSelect: (_stop: unknown, index: number) => {
			const point = plan.pointAt(index);
			const row = point === undefined ? undefined : plan.drawn.rowAt(point, opens.key);
			if (row !== undefined) drill.open(row, opens.column.id);
		},
	};
}

/** The chart's words in the dashboards' own, where they have one; English for the rest. */
const wordsOf = (messages: Messages): Words => ({
	...ENGLISH,
	soFar: messages.soFar,
	total: messages.total,
	more: messages.moreRows,
});

/** A tile's chart, filling its box, with what it does not draw named under it. */
function Tile({ props, kind }: { props: TileRendererProps; kind: Kind }) {
	const { answer, slots, locale, messages, widget } = props;
	// The plan is made again only when the answer or how it reads changes, so its `draw` is stable.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the fields read are listed, not the props object
	const plan = useMemo(
		() => planOf(props, kind),
		[answer, slots, locale, messages, widget.display, kind],
	);
	const words = useMemo(() => wordsOf(messages), [messages]);
	if (plan === undefined) return null;
	return (
		<div className="dd-chart dd-c-tile" data-drillable={props.drill !== undefined}>
			<Chart
				draw={plan.draw}
				words={words}
				{...(locale === undefined ? {} : { locale })}
				{...selectOf(props, plan)}
			/>
			{plan.notDrawn.length === 0 ? null : (
				<p className="dd-chart-note">{messages.notDrawn(plan.notDrawn)}</p>
			)}
		</div>
	);
}

/** Values over time as lines; by category, bars in the answer's order. */
export const LineTile = (props: TileRendererProps) => <Tile props={props} kind="line" />;

/** Values over time as columns; by category, ranked bars. */
export const BarTile = (props: TileRendererProps) => <Tile props={props} kind="bar" />;

/** Register with `<DashboardsProvider renderers={D3_RENDERERS}>`. */
export const D3_RENDERERS = { line: LineTile, bar: BarTile };
