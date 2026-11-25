import { addsUp, isRunning } from "@derive-to/dashboards-core";
import {
	type Drawn,
	fitted,
	type TileRendererProps,
	useTapPreview,
} from "@derive-to/dashboards-react";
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
import { BAR_GAP, FIT_MOST, lyingHeight } from "./fit";
import { type Focused, type Mark, openMark, openPoint, sameMark } from "./marks";

type Tap = (mark: Mark, open: () => void) => void;

import {
	CHART,
	GRID,
	legendText,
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

/** A tap or click on a bar opens the row behind it, with its series' line, by the touch model. */
const barClick = (drill: TileRendererProps["drill"], drawn: Drawn, s: Series, tap: Tap) =>
	drill === undefined
		? {}
		: {
				onClick: (_bar: unknown, point: number) => {
					tap({ point, key: s.key }, () => {
						openPoint(drill, drawn, { point, series: s });
					});
				},
			};

/** A bucket still running: faint, and outlined in its own colour, dashed, so it stands at 3:1. */
const RUNNING = { fillOpacity: 0.45, strokeWidth: 1.5, strokeDasharray: "4 3" } as const;

/** How strong the other bars are while the bar a drill opened from is held: faded back as far as the charts' own are. */
const FADED = { opacity: 0.6 } as const;

/** Whether a bar is one of those faded back: any but the one held, while one is. */
const fades = (held: Mark | undefined, key: string, point: number) =>
	held !== undefined && !(held.key === key && held.point === point);

/**
 * A bar's shape: ringed when the keyboard or a finger is on it, faint and dashed while its
 * bucket runs, and faded back while another bar is the one the open drill started from.
 */
const barShape =
	(at: { ringed: Focused; held: Mark | undefined }, key: string, drawn: Drawn) =>
	(props: BarShapeProps) => (
		<Rectangle
			{...props}
			{...(isRunning(drawn.buckets?.[props.index]) ? { ...RUNNING, stroke: props.fill } : {})}
			{...(fades(at.held, key, props.index) ? FADED : {})}
			{...(at.ringed?.key === key && at.ringed.point === props.index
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

/** The chart's own settings, with room past the end of the value axis where the bars lie down along it. */
const chartOf = (overTime: boolean, axis: ReturnType<typeof yAxis>) =>
	overTime ? CHART : { ...CHART, margin: { ...CHART.margin, right: endRoom(axis) } };

/**
 * What the tile and its picture are given to be as tall as their rows ask: only bars by
 * category told to fit. The picture, which Recharts measures, is of that height and does not
 * stretch, up to the most a tile grows; the tile is as tall as it and says so (`data-fit`), so
 * its row on the grid follows. Otherwise both fill the box they were given.
 */
function sizeOf(fits: boolean, drawn: Drawn) {
	if (!fits) return { root: {}, picture: undefined };
	// Parts that stack are one bar a row; parts that do not stand side by side in it.
	const beside = stacksSplit(drawn) ? 1 : drawn.series.length;
	const height = lyingHeight(drawn.points.length, beside);
	return {
		root: { ...fitted(true), style: { height: "auto" } },
		picture: { flex: "none", height, maxHeight: FIT_MOST },
	};
}

/**
 * A split's legend under a picture that is as tall as its rows, outside it: however many lines
 * its names wrap to, they add to the tile's height and take none of the bars'. Inside the
 * picture, ten names on a phone left Recharts no plot at all. It is for the eye, as the
 * picture is: the chart's table names every series.
 */
function SplitKey({
	painted,
	shown,
}: {
	painted: ReturnType<typeof seriesColors>;
	shown: boolean;
}) {
	if (!shown || painted.length < 2) return null;
	return (
		<ul className="dd-chart-key" aria-hidden="true">
			{painted.map(({ series, color }) => (
				<li key={series.key}>
					<span className="dd-chart-key-swatch" style={{ background: color }} />
					{series.label}
				</li>
			))}
		</ul>
	);
}

/** Whether a legend is drawn in the picture: for several series, unless it is drawn under it (`SplitKey`). */
const legendInside = (series: number, fits: boolean) => series > 1 && !fits;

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
 * name has room to be read and none is skipped. Told to fit, bars by category are as tall as
 * their rows ask; bars over time keep the box they were given.
 */
export function BarTile(props: TileRendererProps) {
	const { answer, locale, drill } = props;
	const [focused, setFocused] = useState<Focused>(null);
	const tap = useTapPreview(sameMark);
	const drawn = toSeries(answer, props, props.slots);
	const { points, series } = drawn;
	const split = stacksSplit(drawn);
	const painted = seriesColors(props, series);
	const overTime = answer.columns[0]?.type === "time" || answer.columns[0]?.grain !== undefined;
	const values = yAxis(series, points, locale, { zero: "always", stacked: split });
	const fits = props.fit === true && !overTime;
	const size = sizeOf(fits, drawn);
	const legend = legendInside(series.length, fits);
	const marked = { ringed: focused ?? tap.shown, held: openMark(drill, drawn) };
	return (
		<div className="dd-chart" data-drillable={drill !== undefined} {...size.root} {...tap.handlers}>
			<div className="dd-chart-picture" aria-hidden="true" style={size.picture}>
				<ResponsiveContainer>
					<BarChart
						{...chartOf(overTime, values)}
						data={points}
						maxBarSize={overTime ? 56 : 28}
						barGap={overTime ? 4 : BAR_GAP}
						layout={overTime ? "horizontal" : "vertical"}
					>
						<CartesianGrid stroke={GRID} vertical={!overTime} horizontal={overTime} />
						{barAxes(overTime, values, points)}
						<Tooltip
							{...TOOLTIP}
							formatter={tooltipFormat(props, drawn)}
							labelFormatter={tooltipLabel(props, drawn)}
						/>
						{legend ? <Legend itemSorter={null} formatter={legendText} /> : null}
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
								{...barClick(drill, drawn, s, tap.tap)}
								shape={barShape(marked, s.key, drawn)}
							/>
						))}
					</BarChart>
				</ResponsiveContainer>
			</div>
			<SplitKey painted={painted} shown={fits} />
			<Beside drawn={drawn} props={props} kind="bar" onFocusMark={setFocused} />
		</div>
	);
}
