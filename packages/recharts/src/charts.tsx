import type { TileRendererProps } from "@derive-to/dashboards-react";
import { useState } from "react";
import {
	Bar,
	BarChart,
	type BarShapeProps,
	CartesianGrid,
	Legend,
	Line,
	LineChart,
	Rectangle,
	ResponsiveContainer,
	Tooltip,
	XAxis,
} from "recharts";
import { yAxes } from "./axes";
import { type Focused, openPoint } from "./marks";
import { OTHER_KEY, type Series, toSeries } from "./series";
import { Beside, cellText } from "./table";

/** A series' colour: the palette in order, and Other always the quiet grey. */
/** Legend words in the text color: a series' hue marks its swatch, never its name. */
const legendText = (value: string) => <span className="dd-chart-legend">{value}</span>;

/** A widget's own colors by series label (`display.colors`), else the palette in order. */
const colorsOf = (props: TileRendererProps): ReadonlyMap<string, unknown> => {
	const colors: unknown = props.widget.display?.["colors"];
	return typeof colors === "object" && colors !== null
		? new Map(Object.entries(colors))
		: new Map();
};

const color = (props: TileRendererProps, s: Series, i: number) => {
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

/** A tooltip's title, with what a click does when the chart drills. */
const tooltipLabel = (props: TileRendererProps) => (label: unknown) =>
	props.drill === undefined ? String(label) : `${String(label)} · ${props.messages.drillHint}`;

/** A click on a bar opens the row behind it, with its series' line. */
const barClick = (
	drill: TileRendererProps["drill"],
	drawn: ReturnType<typeof toSeries>,
	s: Series,
) =>
	drill === undefined
		? {}
		: {
				onClick: (_bar: unknown, point: number) => {
					openPoint(drill, drawn, { point, series: s });
				},
			};

/** A bar's shape: outlined when the keyboard is on it. */
const barShape = (focused: Focused, key: string) => (props: BarShapeProps) => (
	<Rectangle
		{...props}
		{...(focused?.key === key && focused.point === props.index
			? { className: "dd-chart-focus", stroke: "var(--dd-ink)", strokeWidth: 2 }
			: {})}
	/>
);

/** Each line's own stroke, so series part by shape as well as by color. */
const DASHES = [undefined, "6 4", "2 3", "10 3 2 3"] as const;
/** The i-th line's dash, or none for the first: a solid line takes no dash at all. */
const dashOf = (i: number) => {
	const dash = DASHES[i % DASHES.length];
	return dash === undefined ? {} : { strokeDasharray: dash };
};

/** A line's dots: only the one the keyboard is on, ringed. */
const lineDot = (focused: Focused, key: string) =>
	focused?.key === key
		? (dot: { index?: number; cx?: number; cy?: number }) =>
				dot.index === focused.point ? (
					<circle key={dot.index} className="dd-chart-focus" cx={dot.cx} cy={dot.cy} r={5} />
				) : (
					<g key={dot.index} />
				)
		: false;

/** A click on a single line opens the point under it; with several, each opens from its own list. */
function lineClick(drill: TileRendererProps["drill"], drawn: ReturnType<typeof toSeries>) {
	const [only] = drawn.series;
	return (state: { activeTooltipIndex?: number | string | null | undefined }) => {
		const point = Number(state.activeTooltipIndex);
		if (only !== undefined && drawn.series.length === 1 && Number.isInteger(point))
			openPoint(drill, drawn, { point, series: only });
	};
}

/** A line per series over the x axis, usually time buckets. */
/**
 * What every chart is drawn with: the marks list is the keyboard path, so the chart itself is
 * not a second, empty tab stop (Recharts' own layer).
 */
/** The tooltip in the theme's colors, light and dark; the hover band a soft wash, not a gray slab. */
const TOOLTIP = {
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

const CHART = {
	accessibilityLayer: false,
	margin: { top: 4, right: 8, bottom: 0, left: 0 },
} as const;

export function LineTile(props: TileRendererProps) {
	const { answer, locale, drill } = props;
	const [focused, setFocused] = useState<Focused>(null);
	const drawn = toSeries(answer, props);
	const { points, series } = drawn;
	const onClick = lineClick(drill, drawn);
	return (
		<div className="dd-chart" data-drillable={drill !== undefined}>
			<div className="dd-chart-picture" aria-hidden="true">
				<ResponsiveContainer>
					<LineChart {...CHART} data={points} {...(drill === undefined ? {} : { onClick })}>
						<CartesianGrid stroke="var(--dd-line)" vertical={false} />
						<XAxis
							dataKey="x"
							tickLine={false}
							axisLine={false}
							stroke="var(--dd-muted)"
							minTickGap={16}
						/>
						{yAxes(drawn, locale)}
						<Tooltip
							{...TOOLTIP}
							formatter={tooltipFormat(props, drawn)}
							labelFormatter={tooltipLabel(props)}
						/>
						{series.length > 1 ? <Legend itemSorter={null} formatter={legendText} /> : null}
						{series.map((s, i) => (
							<Line
								key={s.key}
								dataKey={s.key}
								name={s.label}
								yAxisId={s.axis}
								stroke={color(props, s, i)}
								strokeWidth={2}
								{...dashOf(i)}
								legendType="plainline"
								dot={lineDot(focused, s.key)}
								isAnimationActive={false}
							/>
						))}
					</LineChart>
				</ResponsiveContainer>
			</div>
			<Beside drawn={drawn} props={props} kind="line" onFocusMark={setFocused} />
		</div>
	);
}

/** Bars per x value; when a second field splits them, its values stack, Other on top. */
export function BarTile(props: TileRendererProps) {
	const { answer, locale, drill } = props;
	const [focused, setFocused] = useState<Focused>(null);
	const drawn = toSeries(answer, props);
	const { points, series, split } = drawn;
	return (
		<div className="dd-chart" data-drillable={drill !== undefined}>
			<div className="dd-chart-picture" aria-hidden="true">
				<ResponsiveContainer>
					<BarChart {...CHART} data={points} maxBarSize={56}>
						<CartesianGrid stroke="var(--dd-line)" vertical={false} />
						<XAxis
							dataKey="x"
							tickLine={false}
							axisLine={false}
							stroke="var(--dd-muted)"
							interval="preserveStartEnd"
							minTickGap={12}
						/>
						{yAxes(drawn, locale)}
						<Tooltip
							{...TOOLTIP}
							formatter={tooltipFormat(props, drawn)}
							labelFormatter={tooltipLabel(props)}
						/>
						{series.length > 1 ? <Legend itemSorter={null} formatter={legendText} /> : null}
						{series.map((s, i) => (
							<Bar
								key={s.key}
								dataKey={s.key}
								name={s.label}
								yAxisId={s.axis}
								fill={color(props, s, i)}
								{...(split
									? { stackId: "split", stroke: "var(--dd-surface)", strokeWidth: 2 }
									: {})}
								radius={split && i < series.length - 1 ? 0 : [4, 4, 0, 0]}
								isAnimationActive={false}
								{...barClick(drill, drawn, s)}
								shape={barShape(focused, s.key)}
							/>
						))}
					</BarChart>
				</ResponsiveContainer>
			</div>
			<Beside drawn={drawn} props={props} kind="bar" onFocusMark={setFocused} />
		</div>
	);
}

/** Register with `<DashboardsProvider renderers={RECHARTS_RENDERERS}>`. */
export const RECHARTS_RENDERERS = { line: LineTile, bar: BarTile };
