import type { TileRendererProps } from "@derive-to/dashboards-react";
import { lastBucketOpen } from "@derive-to/dashboards-react";
import { OTHER_KEY, type Series, type toSeries } from "./series";
import { cellText } from "./table";

/** A series' colour: the palette in order, and Other always the quiet grey. */
/** Legend words in the text color: a series' hue marks its swatch, never its name. */
export const legendText = (value: string) => <span className="dd-chart-legend">{value}</span>;

/** A widget's own colors by series label (`display.colors`), else the palette in order. */
const colorsOf = (props: TileRendererProps): ReadonlyMap<string, unknown> => {
	const colors: unknown = props.widget.display?.["colors"];
	return typeof colors === "object" && colors !== null
		? new Map(Object.entries(colors))
		: new Map();
};

export const color = (props: TileRendererProps, s: Series, i: number) => {
	const own = colorsOf(props).get(s.label);
	if (typeof own === "string") return own;
	return s.key === OTHER_KEY ? "var(--dd-other)" : `var(--dd-series-${(i % 6) + 1})`;
};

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
/** The i-th line's dash, or none for the first: a solid line takes no dash at all. */
export const dashOf = (i: number) => {
	const dash = DASHES[i % DASHES.length];
	return dash === undefined ? {} : { strokeDasharray: dash };
};

/**
 * A tooltip's title: the point's name, "so far" on a time bucket still running, and what a
 * click does when the chart drills.
 */
export const tooltipLabel = (props: TileRendererProps, running?: string) => (label: unknown) =>
	[
		String(label),
		running !== undefined && String(label) === running ? props.messages.soFar : undefined,
		props.drill === undefined ? undefined : props.messages.drillHint,
	]
		.filter((part) => part !== undefined)
		.join(" · ");

/** The x label of the last point when its time bucket is still running. */
export const runningLabel = (props: TileRendererProps, points: readonly { x: string }[]) =>
	lastBucketOpen(props.answer) ? points.at(-1)?.x : undefined;

/** The tooltip in the theme's colors, light and dark; the hover band a soft wash, not a gray slab. */
export const TOOLTIP = {
	separator: ": ",
	contentStyle: {
		background: "var(--dd-surface)",
		border: "1px solid var(--dd-line)",
		borderRadius: "var(--dd-radius)",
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
