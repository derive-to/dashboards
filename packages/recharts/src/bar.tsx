import { addsUp } from "@derive-to/dashboards-core";
import type { Drawn, TileRendererProps } from "@derive-to/dashboards-react";
import { useState } from "react";
import {
	Bar,
	BarChart,
	type BarShapeProps,
	CartesianGrid,
	Legend,
	Rectangle,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { axisWidth, endRoom, yAxis } from "./axis";
import { type Focused, openPoint } from "./marks";
import {
	CHART,
	legendText,
	runningLabel,
	seriesColors,
	TOOLTIP,
	tooltipFormat,
	tooltipLabel,
} from "./parts";
import { type Series, toSeries } from "./series";
import { Beside } from "./table";

/** Category labels are cut to this many characters, with the whole name in the tooltip. */
const LABEL = 24;
const cut = (label: unknown) => {
	const text = String(label);
	return text.length > LABEL ? `${text.slice(0, LABEL - 1)}…` : text;
};

/** Room for the longest category label, in pixels, between a floor and a ceiling. */
const labelWidth = (points: readonly { x: string }[]) =>
	Math.min(180, Math.max(48, 12 + 7 * Math.max(0, ...points.map((p) => cut(p.x).length))));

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

/** A bar's shape: outlined when the keyboard is on it, faint when its bucket is still running. */
const barShape = (focused: Focused, key: string, running: number) => (props: BarShapeProps) => (
	<Rectangle
		{...props}
		{...(props.index === running ? { fillOpacity: 0.45 } : {})}
		{...(focused?.key === key && focused.point === props.index
			? { className: "dd-chart-focus", stroke: "var(--dd-ink)", strokeWidth: 2 }
			: {})}
	/>
);

/** Round ends on the bar's outer end only: its top standing up, its right end lying down. */
const barRadius = (inner: boolean, upright: boolean): [number, number, number, number] | 0 =>
	inner ? 0 : upright ? [4, 4, 0, 0] : [0, 4, 4, 0];

const AXIS = { tickLine: false, axisLine: false, stroke: "var(--dd-muted)" } as const;

/** Bars over time: time along the bottom, values up the side. By category: names down the side. */
function barAxes(
	overTime: boolean,
	values: ReturnType<typeof yAxis>,
	points: readonly { x: string }[],
) {
	return overTime ? (
		<>
			<XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={12} />
			<YAxis {...AXIS} width={axisWidth(values)} {...values} />
		</>
	) : (
		<>
			<XAxis type="number" {...AXIS} {...values} />
			<YAxis
				type="category"
				dataKey="x"
				{...AXIS}
				interval={0}
				width={labelWidth(points)}
				tickFormatter={cut}
			/>
		</>
	);
}

/** The largest value drawn, whichever series holds it. */
const top = ({ points, series }: Pick<Drawn, "points" | "series">) =>
	Math.max(
		0,
		...points.flatMap((point) =>
			series.map((s) => point[s.key]).filter((v): v is number => typeof v === "number"),
		),
	);

/** The chart's own settings, with room past the end of the value axis where the bars lie down along it. */
const chartOf = (overTime: boolean, axis: ReturnType<typeof yAxis>, drawn: Drawn) =>
	overTime ? CHART : { ...CHART, margin: { ...CHART.margin, right: endRoom(axis, top(drawn)) } };

/**
 * Whether a split's parts stack into a whole: only where the answer says its measure adds up,
 * which core's `addsUp` reads. The parts of an average or a rate stand side by side, since a
 * column of one on another would reach a total that means nothing; so do the parts of an
 * answer that does not say (one from an older server).
 */
export function stacksSplit(drawn: Pick<Drawn, "split" | "series">): boolean {
	const [first] = drawn.series;
	return drawn.split && first !== undefined && addsUp(first.column);
}

/**
 * Bars per x value; when a second field splits them, its values stack where the measure adds
 * up (Other on top) and stand side by side where it does not. Bars over
 * time stand up, the bucket still running drawn faint; bars by category lie down, so every
 * name has room to be read and none is skipped.
 */
export function BarTile(props: TileRendererProps) {
	const { answer, locale, drill } = props;
	const [focused, setFocused] = useState<Focused>(null);
	const drawn = toSeries(answer, props, props.slots);
	const { points, series } = drawn;
	const split = stacksSplit(drawn);
	const painted = seriesColors(props, series);
	const overTime = answer.columns[0]?.type === "time" || answer.columns[0]?.grain !== undefined;
	const running = overTime ? runningLabel(props, points) : undefined;
	const values = yAxis(series, points, locale, split);
	return (
		<div className="dd-chart" data-drillable={drill !== undefined}>
			<div className="dd-chart-picture" aria-hidden="true">
				<ResponsiveContainer>
					<BarChart
						{...chartOf(overTime, values, drawn)}
						data={points}
						maxBarSize={overTime ? 56 : 28}
						layout={overTime ? "horizontal" : "vertical"}
					>
						<CartesianGrid stroke="var(--dd-line)" vertical={!overTime} horizontal={overTime} />
						{barAxes(overTime, values, points)}
						<Tooltip
							{...TOOLTIP}
							formatter={tooltipFormat(props, drawn)}
							labelFormatter={tooltipLabel(props, running)}
						/>
						{series.length > 1 ? <Legend itemSorter={null} formatter={legendText} /> : null}
						{painted.map(({ series: s, color }, i) => (
							<Bar
								key={s.key}
								dataKey={s.key}
								name={s.label}
								fill={color}
								{...(split
									? { stackId: "split", stroke: "var(--dd-surface)", strokeWidth: 2 }
									: {})}
								radius={barRadius(split && i < series.length - 1, overTime)}
								isAnimationActive={false}
								{...barClick(drill, drawn, s)}
								shape={barShape(focused, s.key, running === undefined ? -1 : points.length - 1)}
							/>
						))}
					</BarChart>
				</ResponsiveContainer>
			</div>
			<Beside drawn={drawn} props={props} kind="bar" onFocusMark={setFocused} />
		</div>
	);
}
