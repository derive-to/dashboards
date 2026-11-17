import { median } from "d3-array";
import type { Env, Header, Measure, Reference } from "../data/types";
import { headerNodes, plotBox } from "../layout/frame";
import { gutterOf, valueGrid, X_ROOM } from "../marks/axes";
import { placeOn, tickCount, valueAxis } from "../scale/value";
import type { Box, HoverStop, Paint, Scene, SceneNode } from "../scene/types";
import { MUTED, seriesPaint } from "../theme";
import { type Bin, binsOf, edgeLabels, edgesOf } from "./histogram-bins";
import { NOTE_LINE, referenceMarks } from "./histogram-notes";

// How values are spread: response times, deal sizes, session lengths. Bars touch, since the bins
// are one run of numbers, parted only by a hair of surface. The count axis steps in whole
// numbers. A median or a goal is an upright dashed line named at its top, and a highlighted range
// keeps its bars in colour while the rest go grey, with the share inside said in the summary.

export type HistogramOptions = Header & {
	measure: Measure;
	/** About how many bins; from the data's spread when left out. */
	bins?: number;
	/** Values to mark: a median, a mean, a goal. */
	references?: readonly Reference[];
	/** The range to keep in colour, from and to. */
	highlight?: readonly [number, number];
};

/** Room at the right for the last edge's label. */
const RIGHT = 8;

type Frame = {
	plot: Box;
	x: (value: number) => number;
	y: (count: number) => number;
	base: SceneNode[];
};

/** The plot, its two scales, and the count axis' grid and labels. */
function frameOf(bins: readonly Bin[], options: HistogramOptions, env: Env): Frame {
	const format = new Intl.NumberFormat(env.locale, { maximumFractionDigits: 0 });
	const tick = (n: number) => format.format(n);
	const margins = {
		top: (options.references?.length ?? 0) > 0 ? NOTE_LINE + 4 : 0,
		right: RIGHT,
		bottom: X_ROOM,
	};
	const tall = plotBox(env, options, { ...margins, left: 0 }).height;
	const axis = valueAxis(
		bins.map((b) => b.count),
		{ zero: "always", whole: true, count: tickCount(tall) },
	);
	const plot = plotBox(env, options, { ...margins, left: gutterOf(axis, tick, env.measure) });
	const y = placeOn(axis, plot.y + plot.height, plot.y);
	const edges = edgesOf(bins);
	const x = placeOn(
		{ min: edges[0] ?? 0, max: edges.at(-1) ?? 1, ticks: [] },
		plot.x,
		plot.x + plot.width,
	);
	const under = {
		x,
		text: options.measure.tick,
		min: 0,
		max: env.width,
		y: plot.y + plot.height + 9,
		measure: env.measure,
	};
	return {
		plot,
		x,
		y,
		base: [...valueGrid(axis, { plot, place: y, tick }), ...edgeLabels(edges, under)],
	};
}

/** Whether a bin lies in the highlighted range: its middle does. */
const inside = (b: Bin, range: readonly [number, number]) =>
	(b.from + b.to) / 2 >= Math.min(...range) && (b.from + b.to) / 2 <= Math.max(...range);

/** A bar for each bin with values: touching its neighbours, parted by a pixel, rounded on top. */
function bars(bins: readonly Bin[], frame: Frame, options: HistogramOptions): SceneNode[] {
	const hue = seriesPaint(0);
	const { highlight } = options;
	return bins.flatMap((b, i): SceneNode[] => {
		if (b.count === 0) return [];
		const left = frame.x(b.from);
		const top = frame.y(b.count);
		const quiet = highlight !== undefined && !inside(b, highlight);
		return [
			{
				kind: "rect",
				part: "bar",
				key: `bin-${String(i)}`,
				x: left + 0.5,
				y: top,
				width: Math.max(0.5, frame.x(b.to) - left - 1),
				height: Math.max(0, frame.plot.y + frame.plot.height - top),
				fill: quiet ? MUTED : hue,
				radius: [2, 2, 0, 0],
				...(quiet ? { opacity: 0.45 } : {}),
			},
		];
	});
}

/** A stop for each bin: its range, its count, and its share of all values. */
function stopsOf(
	bins: readonly Bin[],
	frame: Frame,
	at: { options: HistogramOptions; total: number; env: Env },
): HoverStop[] {
	const { plot } = frame;
	const { measure } = at.options;
	const whole = new Intl.NumberFormat(at.env.locale, { maximumFractionDigits: 0 });
	const share = new Intl.NumberFormat(at.env.locale, {
		style: "percent",
		maximumFractionDigits: 1,
	});
	const color: Paint = seriesPaint(0);
	return bins.map((b, i) => {
		const left = frame.x(b.from);
		const x = (left + frame.x(b.to)) / 2;
		const y = frame.y(b.count);
		return {
			x,
			y,
			title: `${measure.tick(b.from)}–${measure.tick(b.to)}`,
			band: { x: left, y: plot.y, width: frame.x(b.to) - left, height: plot.height },
			items: [
				{
					key: `bin-${String(i)}`,
					label: "Count",
					value: whole.format(b.count),
					color,
					x,
					y,
					aside: share.format(b.count / at.total),
				},
			],
		};
	});
}

/** What the chart shows, in words: how many values, their median and range, and the highlighted share. */
function summaryOf(values: readonly number[], options: HistogramOptions, locale?: string): string {
	const { measure, highlight } = options;
	if (values.length === 0) return `Histogram of ${measure.label}: there is no data.`;
	const n = new Intl.NumberFormat(locale).format(values.length);
	const mid = median(values) ?? 0;
	const range = `from ${measure.text(Math.min(...values))} to ${measure.text(Math.max(...values))}`;
	const head = `Histogram of ${measure.label}: ${n} values, median ${measure.text(mid)}, ${range}.`;
	if (highlight === undefined) return head;
	const [a, b] = [Math.min(...highlight), Math.max(...highlight)];
	const share = values.filter((v) => v >= a && v <= b).length / values.length;
	const percent = new Intl.NumberFormat(locale, {
		style: "percent",
		maximumFractionDigits: 1,
	}).format(share);
	return `${head} ${percent} of values fall between ${measure.text(a)} and ${measure.text(b)}.`;
}

/** A histogram of some values: how many fall in each bin of one measure. */
export function histogramChart(
	values: readonly number[],
	options: HistogramOptions,
	env: Env,
): Scene {
	const finite = values.filter((v) => Number.isFinite(v));
	const header = headerNodes(env, options);
	const summary = summaryOf(finite, options, env.locale);
	const empty = plotBox(env, options, { left: 0, right: 0, bottom: X_ROOM });
	if (finite.length === 0)
		return { width: env.width, height: env.height, plot: empty, summary, nodes: header };
	const asked = options.bins === undefined ? {} : { bins: options.bins };
	// The bins' count depends on the plot's width, and the width on the count axis' labels: a
	// first try at the whole width finds the labels, the second bins for the width they leave.
	const first = frameOf(binsOf(finite, { width: env.width, ...asked }), options, env);
	const bins = binsOf(finite, { width: first.plot.width, ...asked });
	const frame = frameOf(bins, options, env);
	return {
		width: env.width,
		height: env.height,
		plot: frame.plot,
		summary,
		nodes: [
			...header,
			...frame.base,
			...bars(bins, frame, options),
			...referenceMarks(options.references ?? [], {
				plot: frame.plot,
				x: frame.x,
				measure: options.measure,
				textWidth: env.measure,
				width: env.width,
			}),
		],
		hover: { snap: "x", stops: stopsOf(bins, frame, { options, total: finite.length, env }) },
	};
}
