import {
	ENGLISH,
	type Env,
	type HoverItem,
	type HoverStop,
	type Scene,
	type Words,
} from "@derive-to/dashboards-charts";
import { sharedDisplay } from "@derive-to/dashboards-core";
import type { Messages, TileRendererProps } from "@derive-to/dashboards-react";
import { useMemo } from "react";
import { Chart } from "./Chart";
import type { Planner } from "./plan-of";
import { openOf, type Plan } from "./plan-parts";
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
	if (drill === undefined || (plan.seriesOf === undefined && plan.rowAt === undefined)) return {};
	const opened = (stop: HoverStop, item: HoverItem) => {
		const at = openOf(plan, stop, item);
		const mark = at === undefined ? undefined : drill.props(at.row, at.entry);
		return at === undefined || mark === undefined ? undefined : at;
	};
	return {
		hint: messages.drillHint,
		instruction:
			plan.drew === "line"
				? `${messages.chartPoints}. ${messages.chartSeriesShortcut ?? "Shift+Enter opens the selected series over the whole period."}`
				: messages.chartPoints,
		selectable: (stop: HoverStop, item: HoverItem) => opened(stop, item) !== undefined,
		spoken: (stop: HoverStop, item: HoverItem) =>
			opened(stop, item) === undefined ? undefined : messages.drillMark(itemText(item)),
		onSelect: (stop: HoverStop, item: HoverItem) => {
			const at = opened(stop, item);
			if (at !== undefined) drill.open(at.row, at.entry);
		},
		// The value the open drill started from stays lit while what is behind it is read.
		held: (stop: HoverStop, item: HoverItem) => {
			const at = openOf(plan, stop, item);
			return at !== undefined && drill.isOpen?.(at.row, at.entry) === true;
		},
		// The marks in the order the picture reads them (bars ranked by value, whatever order the
		// answer came in), so a drill steps to the mark beside its own as the eye would.
		onScene: (scene: Scene) => {
			const stops = scene.hover?.stops ?? [];
			drill.order?.(
				stops.flatMap((stop) => stop.items.flatMap((item) => opened(stop, item) ?? [])),
			);
		},
	};
}

/**
 * Wording for marks and tooltips: the charts' English, with the dashboards' own words where they
 * have them. Hosts can translate notes about partial and merged periods.
 */
export const chartWords = (messages: Messages): Words => ({
	...ENGLISH,
	soFar: messages.soFar,
	partial: messages.chartPartial ?? ENGLISH.partial,
	averaged: messages.chartAveraged ?? ENGLISH.averaged,
	merged: messages.chartMerged ?? ENGLISH.merged,
	more: messages.moreRows,
	// What the picture had no room for is said as the note under it says what it does not draw:
	// in the dashboards' own words, the first few by name and the rest counted.
	notShown: (named, more) =>
		messages.notDrawn([...named, ...(more > 0 ? [messages.moreRows(more)] : [])]),
	funnel: messages.chartFunnel ?? ENGLISH.funnel,
});

/**
 * Whether a tile's chart is as tall as its picture asks: the tile is told to fit, and the chart
 * is rows lying down, small multiples, or another that says how tall it is (`Plan.natural`).
 */
const fits = (props: TileRendererProps, plan: Plan) =>
	props.fit === true && (plan.lying === true || plan.panels === true || plan.natural === true);

/**
 * How a tile's plan draws its picture, told whether a value of the tile is the one the open
 * drill started from: the picture is then drawn with that value as its only mark (`Plan.draw`).
 */
function useDraw(plan: Plan | undefined, props: TileRendererProps) {
	const { answer, drill } = props;
	const held = useMemo(
		() => answer.rows.some((_row, place) => drill?.isOpen?.(place) === true),
		[answer, drill],
	);
	return useMemo(() => (env: Env) => (plan ?? unplanned()).draw(env, { held }), [plan, held]);
}

/** A line's name opens its measure or its group over the period. */
function seriesLabels(plan: Plan | undefined, drill: TileRendererProps["drill"]) {
	return plan?.drew === "line" && drill
		? (key: string) => {
				const series = plan.drawn.series.find((s) => s.key === key);
				if (!series) return;
				if (plan.drawn.split) drill.openSeries?.(key, series.column.id);
				else drill.openAll(series.column.id, { by: "trend" });
			}
		: undefined;
}

/** A tile with no plan says it has nothing to draw, and never asks for a picture. */
function unplanned(): never {
	throw new Error("A tile with no plan draws no picture.");
}

function emptyMessage(plan: Plan | undefined, { widget, messages }: TileRendererProps) {
	return plan?.emptyReason ?? sharedDisplay(widget.display).empty ?? messages.noData;
}

/**
 * A tile's chart, filling its box, with what it does not draw named under the picture, inside
 * the chart's box. The chart lays the picture over the note inline, so it holds without any
 * stylesheet; its look (the tooltip, the focus ring) is in `chart.css`, and its reader table stays out of layout even without the theme.
 */
export function Tile({ props, plan: planned }: { props: TileRendererProps; plan: Planner }) {
	const { answer, slots, locale, percentPlaces, messages, widget, notes } = props;
	// The plan is made again only when the answer, its notes or how it reads changes, so its
	// `draw` is stable.
	const plan = useMemo(
		() =>
			planned({
				answer,
				messages,
				widget,
				...(slots === undefined ? {} : { slots }),
				...(locale === undefined ? {} : { locale }),
				...(percentPlaces === undefined ? {} : { percentPlaces }),
				...(notes === undefined ? {} : { notes }),
			}),
		[answer, slots, locale, percentPlaces, messages, widget, notes, planned],
	);
	const words = useMemo(() => chartWords(messages), [messages]);
	// Made again only when the drill or the plan is, so the chart looks for its held value once.
	const { drill } = props;
	const select = useMemo(
		() => (plan === undefined ? {} : selectOf({ drill, messages }, plan)),
		[drill, messages, plan],
	);
	const draw = useDraw(plan, props);
	const endLabels = useMemo(() => seriesLabels(plan, drill), [plan, drill]);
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
				<div className="dd-tile-state">{emptyMessage(plan, props)}</div>
				{note}
			</>
		);
	return (
		<Chart
			draw={draw}
			fit={fits(props, plan)}
			markKeys={false}
			onSeriesSelect={endLabels}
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
			{...(percentPlaces === undefined ? {} : { percentPlaces })}
			{...select}
		>
			{note}
		</Chart>
	);
}
