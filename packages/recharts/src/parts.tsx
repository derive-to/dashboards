import { displayOf, isRunning } from "@derive-to/dashboards-core";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { chartColors } from "@derive-to/dashboards-react";
import { type Drawn, OTHER_KEY, type Series, type toSeries } from "./series";
import { cellText, pointName } from "./table";

/** Legend words in the text color: a series' hue marks its swatch, never its name. */
export const legendText = (value: string) => <span className="dd-chart-legend">{value}</span>;

/** A widget's own colour for a series, by its label (`display.colors`). */
const ownColor = (props: TileRendererProps, s: Series): string | undefined =>
	displayOf("line", props.widget.display).colors?.[s.label];

/** The palette's colours, `--dd-series-1` to `--dd-series-6`. */
const PALETTE = 6;

/**
 * Each series with its colour, in the series' order: the widget's own for it, else Other's quiet grey,
 * else the palette's at the series' slot, which follows the series and not where it is drawn. In
 * one chart two series share a colour only past the palette's six (`chartColors`).
 */
export function seriesColors(props: TileRendererProps, series: readonly Series[]): Painted[] {
	// A series a host built with no slot goes by where it is drawn.
	const placed = series.map((s, at) => (s.key === OTHER_KEY ? {} : { slot: s.slot ?? at }));
	const palette = chartColors(placed, PALETTE);
	return series.map((s, at) => {
		const place = palette[at];
		const fallback = place === undefined ? "var(--dd-other)" : `var(--dd-series-${place + 1})`;
		return { series: s, color: ownColor(props, s) ?? fallback };
	});
}

/** A series of a chart with the colour it is drawn in. */
export type Painted = { series: Series; color: string };

/**
 * A tooltip's value: the answer's own cell behind the point, in its own series' column, so an
 * exact amount reads exactly and each series keeps its unit. Only the pixels use the float.
 */
export function tooltipFormat(props: TileRendererProps, drawn: ReturnType<typeof toSeries>) {
	return (value: unknown, _name: unknown, item: { dataKey?: unknown; payload?: unknown }) => {
		const s = drawn.series.find((x) => x.key === item.dataKey);
		if (s === undefined) return String(value);
		// The point's place travels in the point itself, so no chart kit's copy of it can lose it.
		const payload = item.payload;
		const place =
			typeof payload === "object" && payload !== null && "#" in payload ? payload["#"] : undefined;
		return cellText(props, drawn, { place, series: s, value });
	};
}

/** Each line's own stroke, so series part by shape as well as by color. */
const DASHES = [undefined, "6 4", "2 3", "10 3 2 3"] as const;
/**
 * The i-th line's dash, or none for the first: a solid line takes no dash at all. The dash goes
 * by where the line is drawn, not by its series' slot: its job is to tell the lines of one chart
 * apart without colour, and two slots four apart would share a dash.
 */
export const dashOf = (i: number) => {
	const dash = DASHES[i % DASHES.length];
	return dash === undefined ? {} : { strokeDasharray: dash };
};

/** The place of the point a tooltip is of, which the point itself carries (`#`). */
const placeIn = (payload: readonly { payload?: unknown }[] | undefined): number | undefined => {
	const point = payload?.[0]?.payload;
	const place =
		typeof point === "object" && point !== null && "#" in point ? point["#"] : undefined;
	return typeof place === "number" ? place : undefined;
};

/** A tooltip's title: the point's name (`pointName`), and what a click does when the chart drills. */
export const tooltipLabel =
	(props: TileRendererProps, drawn: Drawn) =>
	(label: unknown, payload?: readonly { payload?: unknown }[]) => {
		const place = placeIn(payload);
		const name = place === undefined ? String(label) : pointName(props, drawn, place);
		return props.drill === undefined ? name : `${name} · ${props.messages.drillHint}`;
	};

/** The x label of the last point when its time bucket is still running. */
export const runningLabel = (drawn: Drawn): string | undefined =>
	isRunning(drawn.buckets?.at(-1)) ? drawn.points.at(-1)?.x : undefined;

/** The tooltip in the theme's colors, light and dark; the hover band a soft wash, not a gray slab. */
/** A plot's gridlines: the softer of the theme's two rules, so a host's heavy border leaves a plot quiet. */
export const GRID = "var(--dd-line-soft, var(--dd-line))";

export const TOOLTIP = {
	separator: ": ",
	contentStyle: {
		background: "var(--dd-surface)",
		border: "1px solid var(--dd-line)",
		borderRadius: "var(--dd-tooltip-radius, 5px)",
		color: "var(--dd-ink)",
	},
	labelStyle: { color: "var(--dd-muted)" },
	itemStyle: { color: "var(--dd-ink)" },
	cursor: { fill: "var(--dd-line)", fillOpacity: 0.4, stroke: "var(--dd-line)" },
} as const;

export const CHART = {
	accessibilityLayer: false,
	margin: { top: 4, right: 8, bottom: 0, left: 0 },
} as const;
