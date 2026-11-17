import { drawable } from "../data/clean";
import { ENGLISH, type Env, type Header, type Measure, type Reference } from "../data/types";
import { headerNodes, plotBox } from "../layout/frame";
import { gutterOf, valueGrid, X_ROOM } from "../marks/axes";
import { placeOn, tickCount, valueAxis } from "../scale/value";
import type { Box, HoverStop, Paint, Scene, SceneNode } from "../scene/types";
import { MUTED, seriesPaint } from "../theme";
import { type Bin, binsOf, edgeLabels, edgesOf } from "./histogram-bins";
import { NOTE_LINE, referenceMarks } from "./histogram-notes";
import { edgeText, highlighted, summaryOf } from "./histogram-words";

// How values are spread: response times, deal sizes, session lengths. Bars touch, since the bins
// are one run of numbers, parted only by a hair of surface. The count axis steps in whole
// numbers. A median or a goal is an upright dashed line named at its top, and a highlighted range
// keeps the bars it overlaps in colour while the rest go grey, with their share said in the summary.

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
/** A plot lower than this has no room for bars worth reading. */
const LOWEST = 24;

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
		text: edgeText(edges, options.measure),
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

/** A bar for each bin with values: touching its neighbours, parted by a pixel, rounded on top. */
function bars(bins: readonly Bin[], frame: Frame, options: HistogramOptions): SceneNode[] {
	const hue = seriesPaint(0);
	const kept = highlighted(bins, options.highlight);
	return bins.flatMap((b, i): SceneNode[] => {
		if (b.count === 0) return [];
		const left = frame.x(b.from);
		const top = frame.y(b.count);
		const quiet = kept[i] !== true;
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
	const name = edgeText(edgesOf(bins), measure);
	const words = at.env.words ?? ENGLISH;
	return bins.map((b, i) => {
		const left = frame.x(b.from);
		const x = (left + frame.x(b.to)) / 2;
		const y = frame.y(b.count);
		return {
			x,
			y,
			title: `${name(b.from)}–${name(b.to)}`,
			band: { x: left, y: plot.y, width: frame.x(b.to) - left, height: plot.height },
			items: [
				{
					key: `bin-${String(i)}`,
					label: words.count,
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

/** A histogram of some values: how many fall in each bin of one measure. */
export function histogramChart(
	values: readonly number[],
	options: HistogramOptions,
	env: Env,
): Scene {
	const finite = values.flatMap((v) => {
		const value = drawable(v);
		return value === null ? [] : [value];
	});
	const header = headerNodes(env, options);
	const empty = plotBox(env, options, { left: 0, right: 0, bottom: X_ROOM });
	const words = { measure: options.measure, highlight: options.highlight, locale: env.locale };
	// With no values, or no room to draw a bar and its edges, the chart is its header alone.
	if (finite.length === 0 || empty.height < LOWEST)
		return {
			width: env.width,
			height: env.height,
			plot: empty,
			summary: summaryOf(finite, binsOf(finite, { width: env.width }), words),
			nodes: header,
		};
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
		summary: summaryOf(finite, bins, words),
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
