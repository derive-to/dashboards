import { type Band, countReads, edgesOf, levelsOf, spanAcross } from "../data/bands";
import type { Env, Header, Measure, Reference } from "../data/types";
import type { AllWords } from "../data/words";
import { plotBox, roomy as plotFits } from "../layout/frame";
import { tickTexts, X_ROOM } from "../marks/axes";
import {
	cappedLegend,
	firstLegend,
	type Legend,
	NAME_MOST,
	SWATCH_ROOM,
	underHeader,
} from "../marks/legend";
import { NOTE_LINE } from "../marks/notes";
import { type Place, placeOn, ticksAcross, type ValueAxis } from "../scale/value";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { LINE, paintAt, TEXT } from "../theme";
import { type Counted, type Read, type Spread, shareOf, spreadOf } from "./density-data";

// Where a density chart's parts go. From the top: its header, a legend that names each group
// that has a curve with its count, a lane or two for the names of the medians and the cut-offs,
// the plot, the bands' edges numbered along its foot, and a line of small words (what has too
// few values for a curve and what has no value at the left, the measure's name at the right).
// Nothing is numbered up the side: a curve's height is a share of its own group, read from the
// tooltip, and the groups are compared by shape. The run across is the bands' own, from the
// first edge to the last (and out to any cut-off past them), so every band is a place a pointer
// finds. How many bands there are depends on the plot's width, and the width on the numbers at
// its two ends: a first try at the whole width finds those, the second cuts bands for the width
// they leave.

/** What the layout reads of a density chart's options: its header, its measure, its cut-offs, and each group's colour by its place. */
export type DensityRule = Header & {
	measure: Measure;
	references?: readonly Reference[] | undefined;
	paints: readonly Paint[];
};

/** What the layout reads besides its points and options: the words it writes, and where it is drawn. */
export type LayoutAt = { words: AllWords; env: Env };

export type DensityLayout = {
	/** The bands for the plot's width, and each group counted in them. */
	spread: Spread;
	plot: Box;
	/** The run of values across the plot: the bands', reaching every cut-off marked past them. */
	span: { min: number; max: number };
	/** The run across with the edges numbered along the foot. */
	axis: ValueAxis;
	/** A value's place across, and a share's height. */
	x: Place;
	y: Place;
	/** The legend over the plot: none for points in no group, or when no group has a curve. */
	legend: Legend | undefined;
	/** The room over the plot kept for the names of the medians and the cut-offs. */
	lane: number;
	/** The top of the line of words under the edges' numbers. */
	footY: number;
	/** Whether there is room for a plot, and for a legend to name every colour it would draw. */
	roomy: boolean;
};

/** The room under the plot: the edges' numbers, then a line of small words. */
const BELOW = X_ROOM + LINE.tick;

/**
 * The lines of names kept over the plot at most: two, so the medians of two groups that stand
 * close together are both named clear of the curves; a third name goes inside the plot.
 */
const LANES = 2;

/** The bands' edges that may be numbered: every one, else every 2nd, 5th, 10th... from zero, so they are round numbers. */
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/** Whether a value stands on a whole number of a step. */
const onStep = (value: number, step: number) =>
	Math.abs(value / step - Math.round(value / step)) < 1e-9;

/**
 * The edges numbered along the foot: the finest set of round ones the width has room for, two
 * at least; else the two ends. Edges, never other round numbers, so the numbers under the plot
 * are the ones a band's tooltip names. One value's one band has none: its median's name says it.
 */
function namedEdges(spread: Spread, room: number): number[] {
	const edges = edgesOf(spread.bands, spread.point);
	const [first, last] = [edges[0], edges.at(-1)];
	const inner = spread.bands[1] ?? spread.bands[0];
	if (first === undefined || last === undefined || inner === undefined || edges.length < 2)
		return [];
	const step = inner.to - inner.from;
	const round = STEPS.map((every) => edges.filter((edge) => onStep(edge, step * every)));
	return round.find((some) => some.length >= 2 && some.length <= room) ?? [first, last];
}

/**
 * The one unit a duration's numbered edges are written in: the largest their largest holds, so
 * the zero beside "2 days" reads "0 days", never "0 sec". None for a measure of one unit.
 */
function unitOf(ticks: readonly number[], units: readonly number[] | undefined) {
	const top = Math.max(0, ...ticks.map((tick) => Math.abs(tick)));
	return units?.find((unit) => top >= unit) ?? units?.at(-1);
}

/** The run across some bands with their numbered edges, for a width, in one unit where it has several. */
function axisOf(
	spread: Spread,
	levels: readonly number[],
	at: { width: number; units: readonly number[] | undefined },
): ValueAxis {
	const span = spanAcross(spread.bands, { point: spread.point, levels });
	const ticks = namedEdges(spread, ticksAcross(at.width) + 1);
	const unit = unitOf(ticks, at.units);
	return { ...span, ticks, ...(unit === undefined ? {} : { unit }) };
}

/**
 * The room kept at each side of the plot so the numbers at its ends are written whole: what
 * half of each end's number reaches past its edge's place, were the plot the whole width.
 */
function sidesOf(axis: ValueAxis, at: { measure: Measure; env: Env }) {
	const { env } = at;
	const text = tickTexts(axis, at.measure);
	const across = Math.max(axis.max - axis.min, Number.MIN_VALUE);
	const past = (tick: number | undefined, from: number) => {
		if (tick === undefined) return 0;
		const inside = (Math.abs(tick - from) / across) * env.width;
		return Math.max(0, Math.ceil(env.measure(text(tick), TEXT.tick) / 2 - inside));
	};
	return { left: past(axis.ticks[0], axis.min), right: past(axis.ticks.at(-1), axis.max) };
}

/**
 * A group's name as the chart writes it beside its count or its median: cut to the room a
 * legend's entry leaves a name beside its count, so a long name is the same few letters in the
 * legend and over its median's line, and neither loses its number. The whole when it was cut.
 */
export function nameOf(group: Counted, at: LayoutAt): { text: string; full?: string } {
	const { env, words } = at;
	const total = countReads(env).text(group.values.length);
	const room = Math.min(NAME_MOST, env.width - SWATCH_ROOM);
	const kept = room - env.measure(words.density.counted("", total), TEXT.name);
	return fitted(group.label, kept, TEXT.name, env.measure);
}

/** A legend's names with the whole of each written as its title where it was cut. */
function whole(nodes: readonly SceneNode[], fulls: readonly (string | undefined)[]): SceneNode[] {
	let named = 0;
	return nodes.map((node) => {
		if (node.kind !== "text" || node.part !== "legend") return node;
		const full = fulls[named++];
		return full === undefined ? node : { ...node, full };
	});
}

/**
 * The legend in some rows: each group that has a curve, by name with its count ("Won · 412"),
 * a square for a filled curve and a stroke for a line alone. A long name is cut here and its
 * count kept: cut by the legend, the count would be what went.
 */
function legendOf(
	groups: readonly Counted[],
	rule: DensityRule,
	at: LayoutAt & { rows: number },
): Legend | undefined {
	const { env, words } = at;
	const count = countReads(env);
	const entries = groups.map((group) => {
		const total = count.text(group.values.length);
		const name = nameOf(group, at);
		return {
			item: {
				key: group.key,
				label: words.density.counted(name.text, total),
				color: paintAt(rule.paints, group.place),
				shape: group.filled ? ("square" as const) : ("line" as const),
			},
			full: name.full === undefined ? undefined : words.density.counted(group.label, total),
		};
	});
	const made = cappedLegend(
		entries.map((entry) => entry.item),
		{ ...underHeader(rule, env), rows: at.rows, env },
	);
	if (made === undefined) return undefined;
	return {
		...made,
		nodes: whole(
			made.nodes,
			entries.map((entry) => entry.full),
		),
	};
}

/** The plot under some room for the legend and the names, between some sides. */
const plotFor = (
	rule: DensityRule,
	env: Env,
	at: { top: number; left?: number; right?: number },
): Box =>
	plotBox(env, rule, { top: at.top, left: at.left ?? 0, right: at.right ?? 0, bottom: BELOW });

/**
 * Where a density chart's parts go, for its points and its options. Groups are told apart by
 * colour only when a legend names them: with no room for one over a plot worth drawing, the
 * chart has no room.
 */
export function layoutOf(read: Read, rule: DensityRule, at: LayoutAt): DensityLayout {
	const { env } = at;
	const levels = levelsOf(rule.references);
	const banding = { text: rule.measure.text, whole: rule.measure.whole, reach: levels };
	const wide = spreadOf(read, { ...banding, width: env.width });
	const notes = (rule.references?.length ?? 0) + wide.groups.length;
	const lane = NOTE_LINE * Math.min(LANES, notes);
	const curved = wide.groups.filter((group) => group.curved);
	const named = read.grouped && curved.length > 0;
	const legend = named
		? firstLegend(
				(rows) => legendOf(curved, rule, { ...at, rows }),
				(made) => made !== undefined && plotFits(plotFor(rule, env, { top: made.height + lane })),
			)
		: undefined;
	const top = (legend?.height ?? 0) + lane;
	const sides = sidesOf(axisOf(wide, levels, { width: env.width, units: rule.measure.units }), {
		measure: rule.measure,
		env,
	});
	const plot = plotFor(rule, env, { top, ...sides });
	const spread = spreadOf(read, { ...banding, width: plot.width });
	const axis = axisOf(spread, levels, { width: plot.width, units: rule.measure.units });
	const foot = plot.y + plot.height;
	return {
		spread,
		plot,
		span: { min: axis.min, max: axis.max },
		axis,
		x: placeOn({ ...axis, ticks: [] }, plot.x, plot.x + plot.width),
		y: placeOn({ min: 0, max: spread.top > 0 ? spread.top : 1, ticks: [] }, foot, plot.y),
		legend,
		lane,
		footY: foot + X_ROOM + 1,
		roomy: plotFits(plot) && (legend !== undefined || !named),
	};
}

/** Where a band runs across, from its lower edge to its upper. */
export function runOf(band: Band, layout: DensityLayout): { left: number; right: number } {
	return { left: layout.x(band.from), right: layout.x(band.to) };
}

/** A band's middle across: where a curve passes through the band's share. */
export const middleOf = (band: Band, layout: DensityLayout): number =>
	layout.x(band.from + (band.to - band.from) / 2);

/**
 * The points a group's curve passes through: the foot at the first band's outer edge, its share
 * in each band at the band's middle, and the foot again at the last band's outer edge.
 */
export function curveOf(group: Counted, layout: DensityLayout): { x: number; y: number }[] {
	const { bands } = layout.spread;
	const [first, last] = [bands[0], bands.at(-1)];
	if (first === undefined || last === undefined) return [];
	const foot = layout.plot.y + layout.plot.height;
	return [
		{ x: layout.x(first.from), y: foot },
		...bands.map((band, i) => ({ x: middleOf(band, layout), y: layout.y(shareOf(group, i)) })),
		{ x: layout.x(last.to), y: foot },
	];
}
