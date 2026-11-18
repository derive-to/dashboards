import { ENGLISH, type HoverItem, type HoverStop, type Words } from "@derive-to/dashboards-charts";
import type { Messages, TileRendererProps } from "@derive-to/dashboards-react";
import { useMemo } from "react";
import { Chart } from "./Chart";
import { type Kind, type Plan, planOf, rowOf } from "./plan";
import { itemText } from "./Reader";

// Line and bar tiles for Derive Dashboards, drawn by the charts package. Over time, a line tile
// draws lines and a bar tile columns; when the x axis is a category, both draw bars. What a
// chart does not draw is named under it. A click opens the row behind the value nearest it;
// with the keyboard, up and down choose a value of a stop over time (a bar by category holds
// one) and Enter opens its row. A value opens only where the drill says its row does
// (`drill.props`), as on the Recharts tiles: a row the server sealed closed offers nothing.
// What the Recharts tiles say, these say in the same words: the tooltip shows the drill's
// hint, a screen reader hears a value that opens as the chart names it, in the dashboards'
// word for a mark that opens (`drillMark`), and, when some value opens, the chart is described
// by the way to move along its points (`chartPoints`): with nothing to open, by nothing. The
// tile's box is the chart's (`dd-chart`), its note inside it under the picture, as on the
// Recharts tiles, so a host's rule on `.dd-chart .dd-chart-note` reaches both.

/**
 * A click or Enter opens the row behind the value chosen, when values stand for rows and the
 * drill opens that row (`drill.props` says only whether it does). A screen reader hears a value
 * that opens in the chart's own words, as the tooltip and the table say it, wrapped in the
 * dashboards' word for a mark that opens (`drillMark`): "Tasks 6. Open what is behind it." Not
 * the drill mark's own name, which the dashboards build from the row's raw cells (an hour as
 * its instant). The stop's title is not in it: the live region says the title when a key moves
 * to the stop, and a key that moves between a stop's values says the value alone, whether or
 * not it opens.
 */
export function selectOf(props: TileRendererProps, plan: Plan) {
	const { drill, messages } = props;
	if (drill === undefined || plan.seriesOf === undefined) return {};
	const opened = (stop: HoverStop, item: HoverItem) => {
		const at = rowOf(plan, stop, item);
		const entry = at?.series.column.id;
		const mark = at === undefined ? undefined : drill.props(at.row, entry);
		return at === undefined || mark === undefined ? undefined : { row: at.row, entry };
	};
	return {
		hint: messages.drillHint,
		instruction: messages.chartPoints,
		selectable: (stop: HoverStop, item: HoverItem) => opened(stop, item) !== undefined,
		spoken: (stop: HoverStop, item: HoverItem) =>
			opened(stop, item) === undefined ? undefined : messages.drillMark(itemText(item)),
		onSelect: (stop: HoverStop, item: HoverItem) => {
			const at = opened(stop, item);
			if (at !== undefined) drill.open(at.row, at.entry);
		},
	};
}

/**
 * The chart's words in the dashboards' own, field by field. The dashboards have a word for a
 * period still running and for the rows there was no room for. For the rest they have none,
 * so English stays: a comparison's "before" and "vs", and the funnel's, waterfall's and
 * histogram's words, which these tiles never draw.
 *
 * Known gap: `partial`, the note on a bucket the data covers only part of ("part of the
 * period"), is drawn by these tiles: it reaches the tooltip, the table and the live text, in
 * English on a translated dashboard, beside "so far" in the dashboards' words. The dashboards'
 * `Messages` has no word for it; until it has, English stays (README, Known gaps).
 */
export const chartWords = (messages: Messages): Words => ({
	soFar: messages.soFar,
	before: ENGLISH.before,
	versus: ENGLISH.versus,
	// Known gap: drawn by these tiles, yet English, as `Messages` has no word for it (above).
	partial: ENGLISH.partial,
	more: messages.moreRows,
	funnel: ENGLISH.funnel,
	waterfall: ENGLISH.waterfall,
	histogram: ENGLISH.histogram,
});

/**
 * A tile's chart, filling its box, with what it does not draw named under the picture, inside
 * the chart's box. The chart lays the picture over the note inline, so it holds without any
 * stylesheet; its look (the tooltip, the focus ring) is in `chart.css`, and what is hidden
 * (`dd-sr-only`) needs the theme's stylesheet.
 */
function Tile({ props, kind }: { props: TileRendererProps; kind: Kind }) {
	const { answer, slots, locale, messages, widget } = props;
	// The plan is made again only when the answer or how it reads changes, so its `draw` is stable.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the fields read are listed, not the props object
	const plan = useMemo(
		() => planOf(props, kind),
		[answer, slots, locale, messages, widget.display, kind],
	);
	const words = useMemo(() => chartWords(messages), [messages]);
	// With no value to draw (an answer with no value column, or none with a value), a chart
	// would be an empty box: the tile says so as the dashboards say it of an answer with no
	// rows, in their words and their class for a tile's state. A tile is never blank.
	if (plan === undefined || plan.empty)
		return <div className="dd-tile-state">{messages.noData}</div>;
	return (
		<Chart
			draw={plan.draw}
			words={words}
			caption={messages.chartTable({ title: widget.title, kind: plan.drew, points: plan.points })}
			// Known gap: the dashboards have one word for a number with no value, the table's
			// cell text ("–"), and no worded form, so the tooltip and the live text say it too
			// (README, Known gaps).
			noValue={messages.noValue}
			{...(locale === undefined ? {} : { locale })}
			{...selectOf(props, plan)}
		>
			{plan.notDrawn.length === 0 ? null : (
				<p className="dd-chart-note">{messages.notDrawn(plan.notDrawn)}</p>
			)}
		</Chart>
	);
}

/** Values over time as lines; by category, bars in the answer's order. */
export const LineTile = (props: TileRendererProps) => <Tile props={props} kind="line" />;

/** Values over time as columns; by category, ranked bars, each with a tick where the widget names what it is read against. */
export const BarTile = (props: TileRendererProps) => <Tile props={props} kind="bar" />;

/** Values over time as a stacked area where they add up, lines where they do not; by category, bars. */
export const AreaTile = (props: TileRendererProps) => <Tile props={props} kind="area" />;

/** A small chart for each series over time, on one scale; by category, bars. */
export const MultiplesTile = (props: TileRendererProps) => <Tile props={props} kind="multiples" />;

/** One value by two fields, each cell shaded by its value. */
export const HeatmapTile = (props: TileRendererProps) => <Tile props={props} kind="heatmap" />;

/** Steps in order, each read against the first and the one before it. */
export const FunnelTile = (props: TileRendererProps) => <Tile props={props} kind="funnel" />;

/** The tiles drawn by the charts package: `<DashboardsProvider renderers={CHARTS_RENDERERS}>`. */
export const CHARTS_RENDERERS = {
	line: LineTile,
	bar: BarTile,
	area: AreaTile,
	multiples: MultiplesTile,
	heatmap: HeatmapTile,
	funnel: FunnelTile,
};
