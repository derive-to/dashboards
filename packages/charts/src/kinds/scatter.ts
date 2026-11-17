import type { Env, Header, Measure, Reference } from "../data/types";
import { zeroLine } from "../marks/axes";
import { scatterReferences } from "../marks/scatter-references";
import { xZeroLine } from "../marks/x-axis";
import type { HoverStop, Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import {
	cleaned,
	colorOf,
	groupsOf,
	namedOf,
	PLAIN,
	radiiOf,
	type ScatterPoint,
} from "./scatter-dots";
import { headerOnly, LOWEST, plotRoom, type ScatterFrame, scatterFrame } from "./scatter-frame";
import { type Dot, dotNodes, groupLegend, nameNodes } from "./scatter-marks";
import { describeScatter } from "./scatter-words";

// A scatter: one dot per thing, placed by two measures, so a reader sees how they move
// together and which things stand apart. Dots are never moved to make room; their names are,
// and a name with no free spot around its dot is left out. By default only the notable dots
// are named: the extremes on each axis and the largest.

export type { ScatterPoint } from "./scatter-dots";

export type ScatterOptions = Header & {
	x: Measure;
	y: Measure;
	/** A dot's area shows this measure, from each point's `size`. */
	size?: Measure;
	/** Which dots are named: the notable ones (the default), all of them, or those listed. */
	label?: "notable" | "all" | readonly string[];
	/** Medians, averages or goals on either axis, drawn as dashed grey lines. */
	references?: { x?: readonly Reference[]; y?: readonly Reference[] };
	/** The palette place of the dots' one colour, when they fall into no groups. */
	slot?: number;
};

/** What a pointer finds at a dot: its name, its two values, and its size when it has one. */
function stopOf(dot: Dot, options: ScatterOptions): HoverStop {
	const item = (key: string, measure: Measure, value: number) => ({
		key,
		label: measure.label,
		value: measure.text(value),
		color: dot.color,
		x: dot.x,
		y: dot.y,
	});
	const { size } = dot.point;
	return {
		x: dot.x,
		y: dot.y,
		title: dot.point.label,
		items: [
			item("x", options.x, dot.point.x),
			item("y", options.y, dot.point.y),
			...(options.size === undefined || size === undefined || !Number.isFinite(size)
				? []
				: [item("size", options.size, size)]),
		],
	};
}

/** Every value an axis must reach: the dots' and the reference lines'. */
const reach = (values: readonly number[], references: readonly Reference[] | undefined) => [
	...values,
	...(references ?? []).map((r) => r.value).filter((v) => Number.isFinite(v)),
];

/** The dots placed in a frame: each point's place, radius and colour. */
function dotsOf(
	kept: readonly ScatterPoint[],
	frame: ScatterFrame,
	options: ScatterOptions,
): Dot[] {
	const groups = groupsOf(kept, options.y);
	const radii = radiiOf(kept, { sized: options.size !== undefined, biggest: frame.biggest });
	const one = seriesPaint(options.slot ?? 0);
	return kept.map((point, index) => ({
		point,
		index,
		x: frame.x(point.x),
		y: frame.y(point.y),
		r: radii[index] ?? PLAIN,
		color: colorOf(point, groups, one),
	}));
}

/** The frame for the points: both axes reach every dot and every reference line. */
function frameOf(
	kept: readonly ScatterPoint[],
	how: { options: ScatterOptions; env: Env; top: number },
): ScatterFrame {
	const { options } = how;
	const refs = options.references ?? {};
	return scatterFrame(
		{
			header: options,
			x: options.x,
			y: options.y,
			xs: reach(
				kept.map((p) => p.x),
				refs.x,
			),
			ys: reach(
				kept.map((p) => p.y),
				refs.y,
			),
			top: how.top,
			sized: options.size !== undefined,
		},
		how.env,
	);
}

/** A scatter of things by two measures, optionally sized by a third and coloured by group. */
export function scatterChart(
	points: readonly ScatterPoint[],
	options: ScatterOptions,
	env: Env,
): Scene {
	const kept = cleaned(points);
	if (plotRoom(env, { header: options, top: 0 }).height < LOWEST)
		return headerOnly({ header: options, summary: describeScatter(kept, options) }, env);
	const legend = groupLegend(groupsOf(kept, options.y), { header: options, env });
	// A legend that would leave the plot no room is left out: the dots still wear their colours.
	const key =
		legend === undefined || plotRoom(env, { header: options, top: legend.height }).height < LOWEST
			? undefined
			: legend;
	const refs = options.references ?? {};
	const frame = frameOf(kept, { options, env, top: key === undefined ? 0 : key.height });
	const { plot } = frame;
	const dots = dotsOf(kept, frame, options);
	const notes = scatterReferences(refs, {
		plot,
		x: frame.x,
		y: frame.y,
		xText: options.x.text,
		yText: options.y.text,
		measure: env.measure,
		dots: dots.map((dot) => ({ x: dot.x, y: dot.y, r: dot.r + 1 })),
	});
	const chosen = namedOf(kept, options.label ?? "notable");
	return {
		width: env.width,
		height: env.height,
		plot,
		summary: describeScatter(kept, options),
		nodes: [
			...frame.base,
			...(key === undefined ? [] : key.nodes),
			...zeroLine(frame.yAxis, { plot, place: frame.y }),
			...xZeroLine(frame.xAxis, { plot, place: frame.x }),
			...notes.lines,
			...dotNodes(dots),
			...notes.names,
			...nameNodes(dots, { chosen, plot, taken: notes.taken, env }),
		],
		hover: { snap: "nearest", stops: dots.map((dot) => stopOf(dot, options)) },
	};
}
