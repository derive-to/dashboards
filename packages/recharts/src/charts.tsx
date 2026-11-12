import type { TileRendererProps } from "@derive-dashboards/react";
import { formatCell, formatTick } from "@derive-dashboards/react";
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
import { type Series, toSeries } from "./series";

const color = (i: number) => `var(--dd-series-${(i % 6) + 1})`;

function axisFormat(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	return (value: number) => formatTick(value, column, locale);
}

function tooltipFormat(series: readonly Series[], locale?: string) {
	const column = series[0]?.column;
	return (value: unknown) =>
		typeof value === "number" ? formatCell(value, column, locale) : String(value);
}

/** A line per series over the x axis, usually time buckets. */
export function LineTile({ answer, locale }: TileRendererProps) {
	const { points, series } = toSeries(answer, locale);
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
					<Tooltip formatter={tooltipFormat(series, locale)} />
					{series.length > 1 ? <Legend /> : null}
					{series.map((s, i) => (
						<Line
							key={s.key}
							dataKey={s.key}
							name={s.label}
							stroke={color(i)}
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

/** Bars per x value; several series stack side by side. */
export function BarTile({ answer, locale }: TileRendererProps) {
	const { points, series } = toSeries(answer, locale);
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
					<Tooltip formatter={tooltipFormat(series, locale)} />
					{series.length > 1 ? <Legend /> : null}
					{series.map((s, i) => (
						<Bar
							key={s.key}
							dataKey={s.key}
							name={s.label}
							fill={color(i)}
							radius={[4, 4, 0, 0]}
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
