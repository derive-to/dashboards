import { type TileRendererProps, useTapPreview } from "@derive-to/dashboards-react";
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
} from "recharts";
import { yAxes } from "./axes";
import { type Focused, type Mark, openPoint, sameMark } from "./marks";
import {
	CHART,
	dashOf,
	GRID,
	legendText,
	runningLabel,
	seriesColors,
	TOOLTIP,
	tooltipFormat,
	tooltipLabel,
} from "./parts";
import { type Drawn, toSeries } from "./series";
import { Beside } from "./table";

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

/** A tap or click on a single line opens the point under it, by the touch model; with several, each opens from its own list. */
function lineClick(
	drill: TileRendererProps["drill"],
	drawn: Drawn,
	tap: (mark: Mark, open: () => void) => void,
) {
	const [only] = drawn.series;
	return (state: { activeTooltipIndex?: number | string | null | undefined }) => {
		const point = Number(state.activeTooltipIndex);
		if (only !== undefined && drawn.series.length === 1 && Number.isInteger(point))
			tap({ point, key: only.key }, () => {
				openPoint(drill, drawn, { point, series: only });
			});
	};
}

/**
 * The bucket still running, shaded and saying so, so its low value reads as unfinished, not as
 * a fall.
 */
function runningArea(props: TileRendererProps, drawn: Drawn) {
	const running = runningLabel(drawn);
	const before = drawn.points.at(-2)?.x;
	return running === undefined || before === undefined ? null : (
		<ReferenceArea
			yAxisId="left"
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
	const tap = useTapPreview(sameMark);
	const drawn = toSeries(answer, props, props.slots);
	const { points, series } = drawn;
	const onClick = lineClick(drill, drawn, tap.tap);
	return (
		<div className="dd-chart" data-drillable={drill !== undefined} {...tap.handlers}>
			<div className="dd-chart-picture" aria-hidden="true">
				<ResponsiveContainer>
					<LineChart {...CHART} data={points} {...(drill === undefined ? {} : { onClick })}>
						<CartesianGrid stroke={GRID} vertical={false} />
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
							labelFormatter={tooltipLabel(props, drawn)}
						/>
						{runningArea(props, drawn)}
						{series.length > 1 ? <Legend itemSorter={null} formatter={legendText} /> : null}
						{seriesColors(props, series).map(({ series: s, color }, i) => (
							<Line
								key={s.key}
								dataKey={s.key}
								name={s.label}
								yAxisId={s.axis}
								stroke={color}
								strokeWidth={2}
								{...dashOf(i)}
								legendType="plainline"
								dot={lineDot(focused ?? tap.shown, s.key)}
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
