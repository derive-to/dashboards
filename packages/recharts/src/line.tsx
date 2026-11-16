import type { TileRendererProps } from "@derive-to/dashboards-react";
import { useState } from "react";
import {
	CartesianGrid,
	Legend,
	Line,
	LineChart,
	ReferenceArea,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { yAxis } from "./axis";
import { type Focused, Marks, openPoint } from "./marks";
import {
	CHART,
	color,
	legendText,
	runningLabel,
	TOOLTIP,
	tooltipFormat,
	tooltipLabel,
} from "./parts";
import { toSeries } from "./series";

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

/**
 * The bucket still running, shaded and saying so, so its low value reads as unfinished, not as
 * a fall.
 */
function runningArea(props: TileRendererProps, points: readonly { x: string }[]) {
	const running = runningLabel(props, points);
	const before = points.at(-2)?.x;
	return running === undefined || before === undefined ? null : (
		<ReferenceArea
			x1={before}
			x2={running}
			fill="var(--dd-line)"
			fillOpacity={0.35}
			stroke="none"
			label={{
				value: props.messages.soFar,
				position: "insideTopRight",
				fill: "var(--dd-muted)",
				fontSize: 11,
			}}
		/>
	);
}

export function LineTile(props: TileRendererProps) {
	const { answer, locale, drill } = props;
	const [focused, setFocused] = useState<Focused>(null);
	const drawn = toSeries(answer, props);
	const { points, series } = drawn;
	const onClick = lineClick(drill, drawn);
	const running = runningLabel(props, points);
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
						{...yAxis(series, points, locale)}
					/>
					<Tooltip
						{...TOOLTIP}
						formatter={tooltipFormat(series, props)}
						labelFormatter={tooltipLabel(props, running)}
					/>
					{runningArea(props, points)}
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
