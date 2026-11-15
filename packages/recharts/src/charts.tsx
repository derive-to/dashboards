import type { TileRendererProps } from "@derive-to/dashboards-react";
import { type CellFormat, formatCell, formatTick } from "@derive-to/dashboards-react";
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
	YAxis,
} from "recharts";
import { type Focused, Marks, openPoint } from "./marks";
import { OTHER_KEY, type Series, toSeries } from "./series";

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

/** A percent axis's top: the data's top rounded up to a step a person reads (10%, 25%, 50%), 100% when all is zero. */
function percentTop(max: number, full: number): number {
	if (!(max > 0)) return full;
	const step =
		[0.05, 0.1, 0.2, 0.25, 0.5, 1].map((s) => s * full).find((s) => max / s <= 5) ?? full;
	return Math.ceil(max / step) * step;
}

/**
 * Counts tick in whole numbers (no 2.5 tasks). A percent axis with nothing above zero still
 * reaches 100%, not 400% of nothing.
 */
function yAxis(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	const whole = column?.type === "int";
	const percent = column?.format === "percent";
	const full = column?.fraction === true ? 1 : 100;
	return {
		allowDecimals: !whole,
		tickFormatter: axisFormat(series, locale),
		...(percent ? { domain: [0, (max: number) => percentTop(max, full)] as const } : {}),
	};
}

function axisFormat(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	return (value: number) => formatTick(value, column, locale);
}

function tooltipFormat(series: readonly Series[], format: CellFormat) {
	const column = series[0]?.column;
	return (value: unknown) =>
		typeof value === "number" ? formatCell(value, column, format) : String(value);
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
					<YAxis
						tickLine={false}
						axisLine={false}
						stroke="var(--dd-muted)"
						width={56}
						{...yAxis(series, locale)}
					/>
					<Tooltip
						{...TOOLTIP}
						formatter={tooltipFormat(series, props)}
						labelFormatter={tooltipLabel(props)}
					/>
					{series.length > 1 ? <Legend itemSorter={null} formatter={legendText} /> : null}
					{series.map((s, i) => (
						<Line
							key={s.key}
							dataKey={s.key}
							name={s.label}
							stroke={color(props, s, i)}
							strokeWidth={2}
							dot={lineDot(focused, s.key)}
							isAnimationActive={false}
						/>
					))}
				</LineChart>
			</ResponsiveContainer>
			<Marks drill={drill} drawn={drawn} rows={answer.rows.length} onFocusMark={setFocused} />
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
					<YAxis
						tickLine={false}
						axisLine={false}
						stroke="var(--dd-muted)"
						width={56}
						{...yAxis(series, locale)}
					/>
					<Tooltip
						{...TOOLTIP}
						formatter={tooltipFormat(series, props)}
						labelFormatter={tooltipLabel(props)}
					/>
					{series.length > 1 ? <Legend itemSorter={null} formatter={legendText} /> : null}
					{series.map((s, i) => (
						<Bar
							key={s.key}
							dataKey={s.key}
							name={s.label}
							fill={color(props, s, i)}
							{...(split ? { stackId: "split", stroke: "var(--dd-surface)", strokeWidth: 2 } : {})}
							radius={split && i < series.length - 1 ? 0 : [4, 4, 0, 0]}
							isAnimationActive={false}
							{...barClick(drill, drawn, s)}
							shape={barShape(focused, s.key)}
						/>
					))}
				</BarChart>
			</ResponsiveContainer>
			<Marks drill={drill} drawn={drawn} rows={answer.rows.length} onFocusMark={setFocused} />
		</div>
	);
}

/** Register with `<DashboardsProvider renderers={RECHARTS_RENDERERS}>`. */
export const RECHARTS_RENDERERS = { line: LineTile, bar: BarTile };
