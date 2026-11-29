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
import { fitOrNone, wholeOf } from "../text/measure";
import { LINE, paintAt, paintsOf, SPACE, TEXT } from "../theme";
import type { ScatterOptions } from "./scatter";
import {
	type Corner,
	DOT,
	everyPoint,
	groupsOf,
	namedCorners,
	oneLevel,
	PICTURED,
	type Placed,
	type PointSet,
	pictureOf,
	picturesWanted,
	radiiOf,
	setsOf,
	sizeless,
	sizesShow,
} from "./scatter-data";
import { type Fitted, fitReach, fitsOf } from "./scatter-fit";

// Where a scatter goes. Both axes are measures: a value axis up the left and one along the
// bottom, each named in words that lie flat (y's over the top left of the plot, x's under the
// bottom right), and a hairline grid both ways. A legend of the groups sits over the plot when
// there is more than one: in the house's rows of legend, else in one, counting the groups it has
// no room to name. With room for neither, the groups are not told apart: every dot wears the
// chart's own colour, since a colour no legend names says nothing. The scales stop short of the
// plot's edges by the widest dot's radius, so a dot at an end of an axis is drawn whole. Each
// dot's place and radius are worked out here too: names and reference lines are placed clear of
// them. So are the fits (one through every point, or one through each group told apart, which
// the y axis reaches) and the words in the plot's corners.

/** What the layout and the marks read of a scatter's options: its header, its measures, its levels, its corners' names and its fit. */
export type ScatterRule = Pick<
	ScatterOptions,
	keyof Header | "x" | "y" | "size" | "references" | "corners" | "fit"
>;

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
	/** The address of the picture drawn over the dot, when the point is drawn as its picture. */
	image?: string;
};

/** A corner's word, placed inside its corner of the plot. */
export type CornerWord = {
	text: string;
	/** The whole name, when `text` is cut from it. */
	full?: string;
	x: number;
	anchor: "start" | "end";
	/** The box the word takes: no name of a dot or of a level is set over it. */
	box: Box;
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
	/** Whether a point with a picture is drawn as it. */
	pictured: boolean;
	/** The fit through each set of points that has one to itself, or why it has none; none when no fit is asked. */
	fits: Fitted[];
	/** The corners' words that have room in their corners. */
	corners: CornerWord[];
};

/**
 * The y axis's name takes a line over the plot, set off from it as a source line is; the x
 * axis's a line under its numbers.
 */
export const NAME_ROOM = LINE.tick + SPACE.gutter;
export const BOTTOM = X_ROOM + LINE.tick;
/** A sized dot's widest, in a plot tall enough for it. */
const LARGEST = 18;

/** An axis over some values whose dots sit near zero or far from it. */
export const axisOf = (values: readonly number[], measure: Measure, count: number) =>
	valueAxis(values, { zero: "near", count, reads: measure });

/** Every value an axis must reach: the dots' and the reference lines' that are numbers. */
export const reach = (values: readonly number[], references: readonly Reference[] | undefined) => [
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
export const insetOf = (biggest: number) => widestReach(biggest);

/**
 * The widest a dot may be in a plot: as asked, but never so wide that its inset takes more than
 * a quarter of either side, so at least half of each axis is left to tell values apart. An
 * inset is a radius and the stroke past it (`insetOf(0)`).
 */
const widestIn = (plot: Box, biggest: number) =>
	Math.max(DOT, Math.min(biggest, Math.min(plot.width, plot.height) / 4 - insetOf(0)));

/**
 * The widest dot a scatter asks room for in a plot so tall: a sized dot's widest, the dot under
 * a picture where points are to be drawn as theirs, else the plain dot.
 */
function askedOf(placed: readonly Placed[], rule: ScatterRule, tall: number): number {
	if (rule.size !== undefined) return Math.max(DOT, Math.min(LARGEST, tall / 8));
	return picturesWanted(placed, false) ? PICTURED : DOT;
}

/** How a scatter's dots are drawn in a plot: how wide the widest may be, whether by their sizes, and whether as their pictures. */
export type Look = { biggest: number; sized: boolean; pictured: boolean };

/**
 * How the dots are drawn in a plot so tall and so wide (`plot`), which may have less room than
 * was asked for: sizes are shown only where they can be told apart, and pictures only where the
 * dot under one fits whole, so a plot too small for either draws plain dots.
 */
export function lookOf(placed: readonly Placed[], rule: ScatterRule, plot: Box): Look {
	const biggest = widestIn(plot, askedOf(placed, rule, plot.height));
	return {
		biggest,
		sized: rule.size !== undefined && sizesShow(placed, biggest),
		pictured: picturesWanted(placed, rule.size !== undefined) && biggest >= PICTURED,
	};
}

/**
 * Each point's dot, placed: its radius the dot under a picture where it is drawn as one, else
 * as its size says, or the plain dot's. Given the places of `only` some of the points (a
 * panel's), their dots alone, sized on the one scale of them all.
 */
export function dotsOf(
	placed: readonly Placed[],
	look: Look,
	place: { x: Place; y: Place },
	only?: readonly number[],
): ScatterDot[] {
	const radii = radiiOf(placed, look);
	return (only ?? placed.map((_p, i) => i)).flatMap((index): ScatterDot[] => {
		const point = placed[index];
		if (point === undefined) return [];
		const image = look.pictured ? pictureOf(point) : undefined;
		return [
			{
				point,
				key: point.key,
				index,
				x: place.x(point.x),
				y: place.y(point.y),
				r: image === undefined ? (radii[index] ?? DOT) : PICTURED,
				hollow: sizeless(point, look.sized),
				...(image === undefined ? {} : { image }),
			},
		];
	});
}

/**
 * How far inside the plot's corner a corner's word stands: four pixels, as a level's name
 * stands off its line.
 */
const INSIDE = 4;
/** The least room a corner's word is worth cutting to: a few letters and an ellipsis. */
const LEAST_WORD = 28;

/** Where the plot is parted in four, and the plot: what a corner's word is placed by. */
type Quarters = { plot: Box; x: number; y: number; env: Env };

/** One corner's word inside its quarter of the plot, cut to it; none when the quarter has no room for a word. */
function cornerWord(corner: Corner, name: string, at: Quarters): CornerWord[] {
	const { plot, env } = at;
	const left = corner.endsWith("Left");
	const top = corner.startsWith("top");
	const right = plot.x + plot.width;
	const bottom = plot.y + plot.height;
	const tall = top ? at.y - plot.y : bottom - at.y;
	const wide = (left ? at.x - plot.x : right - at.x) - 2 * INSIDE;
	const fit = { width: wide, least: LEAST_WORD, font: TEXT.tick, measure: env.measure };
	const text = tall < TEXT.tick.size + 2 * INSIDE ? undefined : fitOrNone(name, fit);
	if (text === undefined) return [];
	const width = env.measure(text, TEXT.tick);
	const x = left ? plot.x + INSIDE : right - INSIDE;
	const y = top ? plot.y + INSIDE : bottom - INSIDE - TEXT.tick.size;
	const box = { x: left ? x : x - width, y, width, height: TEXT.tick.size };
	return [{ text, ...wholeOf(text, name), x, anchor: left ? "start" : "end", box }];
}

/** A place held inside a stretch of pixels. */
const within = (place: number, from: number, length: number) =>
	Math.max(from, Math.min(from + length, place));

/** A box drawn in from its edge by some pixels on every side, never below nothing. */
export const inside = (box: Box, by: number): Box => ({
	x: box.x + by,
	y: box.y + by,
	width: Math.max(0, box.width - 2 * by),
	height: Math.max(0, box.height - 2 * by),
});

/**
 * The corners' words, each inside its own quarter of the plot. `plot` is the box the two scales
 * run over (the plot less the room kept at its edges for a dot drawn whole), so a word stands
 * inside the outermost hairlines, never under the zero line. It is parted on each axis at its
 * one level, when it has exactly one, else down its middle: so with a line on each axis a word
 * never crosses into the quarter beside it, and with none the words are the names of the plot's
 * own corners.
 */
export function cornerWords(
	plot: Box,
	rule: ScatterRule,
	at: { x: Place; y: Place; env: Env },
): CornerWord[] {
	const refs = rule.references ?? {};
	const across = oneLevel(refs.x);
	const up = oneLevel(refs.y);
	const quarters = {
		plot,
		x: across === undefined ? plot.x + plot.width / 2 : within(at.x(across), plot.x, plot.width),
		y: up === undefined ? plot.y + plot.height / 2 : within(at.y(up), plot.y, plot.height),
		env: at.env,
	};
	return namedCorners(rule.corners).flatMap(({ corner, name }) =>
		cornerWord(corner, name, quarters),
	);
}

/**
 * The sets of points a fit runs through: each group's where groups are told apart by colour,
 * those in no group among them too; every point as one where none is. A fit follows colour, so
 * no line through all of them runs under coloured groups, against every one of them.
 */
const fitSets = (placed: readonly Placed[], groups: readonly Group[]): PointSet[] =>
	groups.length === 0 ? [everyPoint(placed)] : setsOf(placed);

/** The least room kept at the plot's right: the picture's edge never touches the last hairline. */
export const EDGE_AIR = 4;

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
	at: { env: Env; top: number; inset: number; fitted: readonly number[] },
) {
	const { env, top } = at;
	const refs = rule.references ?? {};
	const tall = plotRoom(env, { header: rule, top }).height;
	// The y axis reaches where the fits run: a line's end may stand past every dot.
	const yAxis = axisOf(
		reach([...placed.map((p) => p.y), ...at.fitted], refs.y),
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
	const fits = fitsOf(placed, fitSets(placed, groups), rule.fit);
	const top = legend?.height ?? 0;
	const tall = plotRoom(env, { header: rule, top }).height;
	const inset = insetOf(askedOf(placed, rule, tall));
	const fitted = fitReach(fits);
	const { xAxis, yAxis, plot } = axesOf(placed, rule, { env, top, inset, fitted });
	const look = lookOf(placed, rule, plot);
	const edge = insetOf(look.biggest);
	const x = placeOn(xAxis, plot.x + edge, plot.x + plot.width - edge);
	const y = placeOn(yAxis, plot.y + plot.height - edge, plot.y + edge);
	return {
		plot,
		xAxis,
		yAxis,
		x,
		y,
		sized: look.sized,
		pictured: look.pictured,
		groups,
		legend,
		dots: dotsOf(placed, look, { x, y }),
		fits,
		corners: cornerWords(inside(plot, edge), rule, { x, y, env }),
	};
}

/**
 * How far past a pictured dot's colour the ring that lights it runs: the surface that ring is
 * drawn on reaches three pixels to each side of it, so this far out it leaves the picture's own
 * ring whole.
 */
const LIT_OFF = 3;
/** How many points the ring that lights a pictured dot runs through: a circle to the eye at its size. */
const LIT_POINTS = 24;

/**
 * The ring round a pictured dot, as points in order: what lights when a pointer finds it, in
 * place of the dot every other value is lit by, which would be drawn over the picture.
 */
export function ringOf(one: ScatterDot): [number, number][] {
	const r = dotReach(one.r, true) + LIT_OFF;
	return Array.from({ length: LIT_POINTS }, (_v, i): [number, number] => {
		const turn = (2 * Math.PI * i) / LIT_POINTS;
		return [one.x + r * Math.cos(turn), one.y + r * Math.sin(turn)];
	});
}
