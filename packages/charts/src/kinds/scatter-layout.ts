import type { Env, Header, Measure, Reference } from "../data/types";
import { plotBox, roomy } from "../layout/frame";
import { gutterOf, tickTexts, X_ROOM } from "../marks/axes";
import { dotReach, widestReach } from "../marks/dot";
import { cappedLegend, firstLegend, type Legend, underHeader } from "../marks/legend";
import {
	type Place,
	placeOn,
	tickCount,
	ticksAcross,
	type ValueAxis,
	valueAxis,
} from "../scale/value";
import type { Box, Paint } from "../scene/types";
import { LINE, paintAt, paintsOf, SPACE, TEXT } from "../theme";
import type { ScatterOptions } from "./scatter";
import { DOT, groupsOf, type Placed, radiiOf, sizeless, sizesShow } from "./scatter-data";

// Where a scatter goes. Both axes are measures: a value axis up the left and one along the
// bottom, each named in words that lie flat (y's over the top left of the plot, x's under the
// bottom right), and a hairline grid both ways. A legend of the groups sits over the plot when
// there is more than one: in the house's rows of legend, else in one, counting the groups it has
// no room to name. With room for neither, the groups are not told apart: every dot wears the
// chart's own colour, since a colour no legend names says nothing. The scales stop short of the
// plot's edges by the widest dot's radius, so a dot at an end of an axis is drawn whole. Each
// dot's place and radius are worked out here too: names and reference lines are placed clear of
// them.

/** What the layout and the marks read of a scatter's options: its header, its measures and its levels. */
export type ScatterRule = Pick<ScatterOptions, keyof Header | "x" | "y" | "size" | "references">;

/**
 * A dot placed: its point, its key and place in the data, where it sits, its radius, and whether
 * it is drawn hollow, for a size it lacks in a sized chart.
 */
export type ScatterDot = {
	point: Placed;
	key: string;
	index: number;
	x: number;
	y: number;
	r: number;
	hollow: boolean;
};

/** A group of dots, by its name, and its colour. */
export type Group = { name: string; color: Paint };

export type ScatterLayout = {
	plot: Box;
	xAxis: ValueAxis;
	yAxis: ValueAxis;
	x: Place;
	y: Place;
	/** Whether dots are drawn by their sizes. */
	sized: boolean;
	/** The groups told apart by colour: none when the legend has no room to name them. */
	groups: Group[];
	/** The legend drawn: none for one group, or when it would leave the plot no room. */
	legend: Legend | undefined;
	dots: ScatterDot[];
};

/**
 * The y axis's name takes a line over the plot, set off from it as a source line is; the x
 * axis's a line under its numbers.
 */
export const NAME_ROOM = LINE.tick + SPACE.gutter;
const BOTTOM = X_ROOM + LINE.tick;
/** A sized dot's widest, in a plot tall enough for it. */
const LARGEST = 18;

/** An axis over some values whose dots sit near zero or far from it. */
const axisOf = (values: readonly number[], measure: Measure, count: number) =>
	valueAxis(values, { zero: "near", count, reads: measure });

/** Every value an axis must reach: the dots' and the reference lines' that are numbers. */
const reach = (values: readonly number[], references: readonly Reference[] | undefined) => [
	...values,
	...(references ?? []).map((r) => r.value).filter((v) => Number.isFinite(v)),
];

/** The circle no name may reach into: the dot and the half of its stroke outside it. */
export const clearOf = (d: ScatterDot) => ({ x: d.x, y: d.y, r: dotReach(d.r, d.hollow) });

/**
 * Each group with its colour: the one its points ask for (`groupsOf`), else the next free place
 * in the palette, by the palette rule a chart's series take theirs by; and whether any group
 * asks for a colour.
 */
function paintedGroups(placed: readonly Placed[]): { groups: Group[]; asked: boolean } {
	const tints = groupsOf(placed);
	const paints = paintsOf(tints);
	return {
		groups: tints.map((g, i) => ({ name: g.name, color: paintAt(paints, i) })),
		asked: tints.some((g) => g.color !== undefined || g.slot !== undefined),
	};
}

/** The legend over the plot in some rows, when the dots fall into more than one group and it fits. */
function legendOf(
	groups: readonly Group[],
	at: { header: Header; rows: number; env: Env },
): Legend | undefined {
	const { env } = at;
	if (groups.length < 2) return undefined;
	// The legend cuts a long name itself.
	const items = groups.map((g) => ({
		key: g.name,
		label: g.name,
		color: g.color,
		shape: "dot" as const,
	}));
	return cappedLegend(items, { ...underHeader(at.header, env), rows: at.rows, env });
}

/**
 * The groups told apart and their legend: in the house's rows, else one row, whichever first
 * leaves the plot room. With room for neither, no group is told apart. One group that holds
 * every dot needs no name, and paints them only when it asks for a colour: asking for none, the
 * dots wear the chart's own. One that holds some would part them by a colour nothing names.
 */
function namedGroups(placed: readonly Placed[], rule: ScatterRule, env: Env) {
	const { groups, asked } = paintedGroups(placed);
	const whole = placed.every((p) => p.group !== undefined);
	if (groups.length < 2) return { groups: whole && asked ? groups : [], legend: undefined };
	const legend = firstLegend(
		(rows) => legendOf(groups, { header: rule, rows, env }),
		(made) => made !== undefined && roomy(plotRoom(env, { header: rule, top: made.height })),
	);
	return legend === undefined ? { groups: [], legend } : { groups, legend };
}

/**
 * The room a value inset leaves on one side of an axis: the widest dot's reach, filled or
 * hollow, so a dot at an end is drawn whole.
 */
const insetOf = (biggest: number) => widestReach(biggest);

/**
 * The widest a dot may be in a plot: as asked, but never so wide that its inset takes more than
 * a quarter of either side, so at least half of each axis is left to tell values apart. An
 * inset is a radius and the stroke past it (`insetOf(0)`).
 */
const widestIn = (plot: Box, biggest: number) =>
	Math.max(DOT, Math.min(biggest, Math.min(plot.width, plot.height) / 4 - insetOf(0)));

/** The least room kept at the plot's right: the picture's edge never touches the last hairline. */
const EDGE_AIR = 4;

/** The plot's box with room above it for a legend this tall, before the axes' numbers. */
const plotRoom = (env: Env, at: { header: Header; top: number; left?: number; right?: number }) =>
	plotBox(env, at.header, {
		top: at.top + NAME_ROOM,
		bottom: BOTTOM,
		left: at.left ?? 0,
		right: at.right ?? 0,
	});

/** Both axes, and the plot between them: the y axis's numbers at the left, the x axis's half-ends inside. */
function axesOf(
	placed: readonly Placed[],
	rule: ScatterRule,
	at: { env: Env; top: number; inset: number },
) {
	const { env, top } = at;
	const refs = rule.references ?? {};
	const tall = plotRoom(env, { header: rule, top }).height;
	const yAxis = axisOf(
		reach(
			placed.map((p) => p.y),
			refs.y,
		),
		rule.y,
		tickCount(tall),
	);
	const gutter = gutterOf(yAxis, rule.y, env.measure);
	// The x axis's ticks are counted over the plot's width, its numbers' room at the ends aside.
	const wide = plotRoom(env, { header: rule, top, left: gutter }).width;
	const xAxis = axisOf(
		reach(
			placed.map((p) => p.x),
			refs.x,
		),
		rule.x,
		ticksAcross(wide),
	);
	const xText = tickTexts(xAxis, rule.x);
	const half = (value: number | undefined) =>
		value === undefined ? 0 : env.measure(xText(value), TEXT.tick) / 2;
	const left = Math.max(gutter, half(xAxis.ticks[0]) - at.inset);
	const right = Math.max(EDGE_AIR, half(xAxis.ticks.at(-1)) - at.inset + 1);
	const plot = plotRoom(env, { header: rule, top, left: Math.ceil(left), right });
	return { xAxis, yAxis, plot };
}

/**
 * Where a scatter's parts go: both axes, the plot, each dot, and the legend when the dots fall
 * into groups. Groups the legend has no room to name are not told apart by colour.
 */
export function layoutOf(placed: readonly Placed[], rule: ScatterRule, env: Env): ScatterLayout {
	const { groups, legend } = namedGroups(placed, rule, env);
	const top = legend?.height ?? 0;
	const tall = plotRoom(env, { header: rule, top }).height;
	const asked = rule.size === undefined ? DOT : Math.max(DOT, Math.min(LARGEST, tall / 8));
	const { xAxis, yAxis, plot } = axesOf(placed, rule, { env, top, inset: insetOf(asked) });
	const biggest = widestIn(plot, asked);
	const sized = rule.size !== undefined && sizesShow(placed, biggest);
	const inset = insetOf(biggest);
	const x = placeOn(xAxis, plot.x + inset, plot.x + plot.width - inset);
	const y = placeOn(yAxis, plot.y + plot.height - inset, plot.y + inset);
	const radii = radiiOf(placed, { sized, biggest });
	const dots = placed.map((point, index) => ({
		point,
		key: point.key,
		index,
		x: x(point.x),
		y: y(point.y),
		r: radii[index] ?? DOT,
		hollow: sizeless(point, sized),
	}));
	return {
		plot,
		xAxis,
		yAxis,
		x,
		y,
		sized,
		groups,
		legend,
		dots,
	};
}
