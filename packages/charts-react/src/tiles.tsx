import { ENGLISH, type HoverItem, type HoverStop, type Words } from "@derive-to/dashboards-charts";
import { sharedDisplay } from "@derive-to/dashboards-core";
import type { Messages, TileRendererProps } from "@derive-to/dashboards-react";
import { useMemo } from "react";
import { Chart } from "./Chart";
import type { Planner } from "./plan-of";
import { type Plan, rowOf } from "./plan-parts";
import { itemText } from "./Reader";
import { noteOf } from "./words";

// Chart tiles for Derive Dashboards, drawn by the charts package. Over time, a line tile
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
export function selectOf(
	props: {
		drill?: TileRendererProps["drill"] | undefined;
		messages: TileRendererProps["messages"];
	},
	plan: Plan,
) {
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
		// The value the open drill started from stays lit while what is behind it is read.
		held: (stop: HoverStop, item: HoverItem) => {
			const at = rowOf(plan, stop, item);
			return at !== undefined && drill.isOpen?.(at.row, at.series.column.id) === true;
		},
	};
}

/** Wording for marks and tooltips. Hosts can translate notes about partial and merged periods. */
export const chartWords = (messages: Messages): Words => ({
	soFar: messages.soFar,
	before: ENGLISH.before,
	versus: ENGLISH.versus,
	partial: messages.chartPartial ?? ENGLISH.partial,
	averaged: messages.chartAveraged ?? ENGLISH.averaged,
	merged: messages.chartMerged ?? ENGLISH.merged,
	more: messages.moreRows,
	// What the picture had no room for is said as the note under it says what it does not draw:
	// in the dashboards' own words, the first few by name and the rest counted.
	notShown: (named, more) =>
		messages.notDrawn([...named, ...(more > 0 ? [messages.moreRows(more)] : [])]),
	notDrawn: ENGLISH.notDrawn,
	funnel: messages.chartFunnel ?? ENGLISH.funnel,
	waterfall: ENGLISH.waterfall,
	histogram: ENGLISH.histogram,
	// The words of the charts of a whole, of a flow and of a swarm, which no tile draws yet: English.
	other: ENGLISH.other,
	holds: ENGLISH.holds,
	share: ENGLISH.share,
	otherPlus: ENGLISH.otherPlus,
	belowZero: ENGLISH.belowZero,
	total: ENGLISH.total,
	noRows: ENGLISH.noRows,
	everyMissing: ENGLISH.everyMissing,
	noneAbove: ENGLISH.noneAbove,
	notWhole: ENGLISH.notWhole,
	noRoom: ENGLISH.noRoom,
	shareOfValued: ENGLISH.shareOfValued,
	ofValued: ENGLISH.ofValued,
	shareOfAbove: ENGLISH.shareOfAbove,
	ofAbove: ENGLISH.ofAbove,
	unshared: ENGLISH.unshared,
	notInShares: ENGLISH.notInShares,
	belowZeros: ENGLISH.belowZeros,
	zeros: ENGLISH.zeros,
	tooSmalls: ENGLISH.tooSmalls,
	tooSmall: ENGLISH.tooSmall,
	unshown: ENGLISH.unshown,
	atLeast: ENGLISH.atLeast,
	noValues: ENGLISH.noValues,
	unvalued: ENGLISH.unvalued,
	noPaths: ENGLISH.noPaths,
	pathless: ENGLISH.pathless,
	outcome: ENGLISH.outcome,
	dotArea: ENGLISH.dotArea,
	noSize: ENGLISH.noSize,
	ringNoSize: ENGLISH.ringNoSize,
	sizeBelow: ENGLISH.sizeBelow,
	ringSizeBelow: ENGLISH.ringSizeBelow,
	flow: ENGLISH.flow,
	parts: ENGLISH.parts,
	swarm: ENGLISH.swarm,
});

/**
 * Whether a tile's chart is as tall as its picture asks: the tile is told to fit, and the chart
 * is rows lying down or small multiples, the kinds that say how tall they are.
 */
const fits = (props: TileRendererProps, plan: Plan) =>
	props.fit === true && (plan.lying === true || plan.panels === true);

/**
 * A tile's chart, filling its box, with what it does not draw named under the picture, inside
 * the chart's box. The chart lays the picture over the note inline, so it holds without any
 * stylesheet; its look (the tooltip, the focus ring) is in `chart.css`, and its reader table stays out of layout even without the theme.
 */
export function Tile({ props, plan: planned }: { props: TileRendererProps; plan: Planner }) {
	const { answer, slots, locale, messages, widget } = props;
	// The plan is made again only when the answer or how it reads changes, so its `draw` is stable.
	const plan = useMemo(
		() =>
			planned({
				answer,
				messages,
				widget,
				...(slots === undefined ? {} : { slots }),
				...(locale === undefined ? {} : { locale }),
			}),
		[answer, slots, locale, messages, widget, planned],
	);
	const words = useMemo(() => chartWords(messages), [messages]);
	// Made again only when the drill or the plan is, so the chart looks for its held value once.
	const { drill } = props;
	const select = useMemo(
		() => (plan === undefined ? {} : selectOf({ drill, messages }, plan)),
		[drill, messages, plan],
	);
	const said =
		plan === undefined
			? ""
			: noteOf({ summed: plan.summed ?? [], notDrawn: plan.notDrawn }, messages);
	const note = said === "" ? null : <p className="dd-chart-note">{said}</p>;
	// With no value to draw (an answer with no value column, or none with a value), a chart
	// would be an empty box: the tile says so as the dashboards say it of an answer with no
	// rows, in their words and their class for a tile's state. A tile is never blank.
	if (plan === undefined || plan.empty)
		return (
			<>
				<div className="dd-tile-state">
					{sharedDisplay(widget.display).empty ?? messages.noData}
				</div>
				{note}
			</>
		);
	return (
		<Chart
			draw={plan.draw}
			fit={fits(props, plan)}
			markKeys={false}
			{...(messages.chartTablePages === undefined ? {} : { tablePages: messages.chartTablePages })}
			// The provider fills every word a host leaves out, so a tile brings none of the catalog.
			{...(messages.chartTooSmall === undefined ? {} : { noPlot: messages.chartTooSmall })}
			words={words}
			caption={messages.chartTable({ title: widget.title, kind: plan.drew, points: plan.points })}
			// Known gap: the dashboards have one word for a number with no value, the table's
			// cell text ("–"), and no worded form, so the tooltip and the live text say it too
			// (README, Known gaps).
			noValue={messages.noValue}
			{...(locale === undefined ? {} : { locale })}
			{...select}
		>
			{note}
		</Chart>
	);
}
