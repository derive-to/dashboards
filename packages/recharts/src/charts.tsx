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
import { OTHER_KEY, type Series, toSeries } from "./series";

/** A series' colour: the palette in order, and Other always the quiet grey. */
const color = (s: Series, i: number) =>
	s.key === OTHER_KEY ? "var(--dd-other)" : `var(--dd-series-${(i % 6) + 1})`;

function axisFormat(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	return (value: number) => formatTick(value, column, locale);
}

function tooltipFormat(series: readonly Series[], format: CellFormat) {
	const column = series[0]?.column;
	return (value: unknown) =>
		typeof value === "number" ? formatCell(value, column, format) : String(value);
}

/** A line per series over the x axis, usually time buckets. */
export function LineTile(props: TileRendererProps) {
	const { answer, locale } = props;
	const { points, series } = toSeries(answer, props);
	return (
		<div className="dd-chart">
			<ResponsiveContainer>
				<LineChart data={points} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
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
					{series.length > 1 ? <Legend itemSorter={null} /> : null}
					{series.map((s, i) => (
						<Line
							key={s.key}
							dataKey={s.key}
							name={s.label}
							stroke={color(s, i)}
							strokeWidth={2}
							dot={false}
							isAnimationActive={false}
						/>
					))}
				</LineChart>
			</ResponsiveContainer>
		</div>
	);
}

/** Bars per x value; when a second field splits them, its values stack, Other on top. */
export function BarTile(props: TileRendererProps) {
	const { answer, locale } = props;
	const { points, series, split } = toSeries(answer, props);
	return (
		<div className="dd-chart">
			<ResponsiveContainer>
				<BarChart data={points} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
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
					{series.length > 1 ? <Legend itemSorter={null} /> : null}
					{series.map((s, i) => (
						<Bar
							key={s.key}
							dataKey={s.key}
							name={s.label}
							fill={color(s, i)}
							{...(split ? { stackId: "split" } : {})}
							radius={split && i < series.length - 1 ? 0 : [4, 4, 0, 0]}
							isAnimationActive={false}
						/>
					))}
				</BarChart>
			</ResponsiveContainer>
		</div>
	);
}

/** Register with `<DashboardsProvider renderers={RECHARTS_RENDERERS}>`. */
export const RECHARTS_RENDERERS = { line: LineTile, bar: BarTile };
