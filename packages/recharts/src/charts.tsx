import type { TileRendererProps } from "@derive-to/dashboards-react";
import { type CellFormat, formatCell, formatTick } from "@derive-to/dashboards-react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	Legend,
	Line,
	LineChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { Marks, openPoint } from "./marks";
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

function axisFormat(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	return (value: number) => formatTick(value, column, locale);
}

function tooltipFormat(series: readonly Series[], format: CellFormat) {
	const column = series[0]?.column;
	return (value: unknown) =>
		typeof value === "number" ? formatCell(value, column, format) : String(value);
}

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
export function LineTile(props: TileRendererProps) {
	const { answer, locale, drill } = props;
	const drawn = toSeries(answer, props);
	const { points, series } = drawn;
	const onClick = lineClick(drill, drawn);
	return (
		<div className="dd-chart" data-drillable={drill !== undefined}>
			<ResponsiveContainer>
				<LineChart
					data={points}
					margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
					{...(drill === undefined ? {} : { onClick })}
				>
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
						tickFormatter={axisFormat(series, locale)}
					/>
					<Tooltip formatter={tooltipFormat(series, props)} />
					{series.length > 1 ? <Legend itemSorter={null} formatter={legendText} /> : null}
					{series.map((s, i) => (
						<Line
							key={s.key}
							dataKey={s.key}
							name={s.label}
							stroke={color(props, s, i)}
							strokeWidth={2}
							dot={false}
							isAnimationActive={false}
						/>
					))}
				</LineChart>
			</ResponsiveContainer>
			<Marks drill={drill} drawn={drawn} rows={answer.rows.length} />
		</div>
	);
}

/** Bars per x value; when a second field splits them, its values stack, Other on top. */
export function BarTile(props: TileRendererProps) {
	const { answer, locale, drill } = props;
	const drawn = toSeries(answer, props);
	const { points, series, split } = drawn;
	return (
		<div className="dd-chart" data-drillable={drill !== undefined}>
			<ResponsiveContainer>
				<BarChart data={points} maxBarSize={56} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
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
						tickFormatter={axisFormat(series, locale)}
					/>
					<Tooltip formatter={tooltipFormat(series, props)} />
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
							{...(drill === undefined
								? {}
								: {
										onClick: (_bar: unknown, point: number) => {
											openPoint(drill, drawn, { point, series: s });
										},
									})}
						/>
					))}
				</BarChart>
			</ResponsiveContainer>
			<Marks drill={drill} drawn={drawn} rows={answer.rows.length} />
		</div>
	);
}

/** Register with `<DashboardsProvider renderers={RECHARTS_RENDERERS}>`. */
export const RECHARTS_RENDERERS = { line: LineTile, bar: BarTile };
