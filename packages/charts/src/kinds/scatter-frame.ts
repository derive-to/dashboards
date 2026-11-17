import type { Env, Header, Measure } from "../data/types";
import { headerNodes, plotBox } from "../layout/frame";
import { gutterOf, TICK_FONT, valueGrid, X_ROOM } from "../marks/axes";
import { xGrid } from "../marks/x-axis";
import { type Place, placeOn, tickCount, type ValueAxis, valueAxis } from "../scale/value";
import type { Box, Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { MUTED, TYPE } from "../theme";

// The frame of a chart whose two axes are both measures: a value axis up the left and one
// along the bottom, each named in words that lie flat (y's over the top left of the plot, x's
// under the bottom right), and a hairline grid both ways. The marks' scales stop short of the
// plot's edges by the widest dot's radius, so a dot at an end of an axis is drawn whole.

export type ScatterFrame = {
	plot: Box;
	xAxis: ValueAxis;
	yAxis: ValueAxis;
	x: Place;
	y: Place;
	/** The widest a dot may be drawn, for the room the plot leaves at its edges. */
	biggest: number;
	/** The header, both grids and their numbers, and the axes' names. */
	base: readonly SceneNode[];
};

export type ScatterFrameRule = {
	header: Header;
	x: Measure;
	y: Measure;
	/** Every value each axis must reach: the dots' and the reference lines'. */
	xs: readonly number[];
	ys: readonly number[];
	/** Room above the plot for a legend. */
	top: number;
	/** Whether dots are sized by a value, and so may be wider than the plain dot. */
	sized: boolean;
};

const NAME_FONT = { size: TYPE.tick, weight: 500 };
/** The y axis's name takes a line over the plot; the x axis's a line under its numbers. */
const NAME_ROOM = TYPE.tick + 8;
const BOTTOM = X_ROOM + TYPE.tick + 4;
const DOT = 4;
const LARGEST = 18;
/** Room for about one x tick every this many pixels. */
const X_STEP = 90;

/** An axis over some values whose dots sit near zero or far from it. */
const axisOf = (values: readonly number[], measure: Measure, count: number) =>
	valueAxis(values, { zero: "near", count, ...(measure.whole === true ? { whole: true } : {}) });

/** The two axes' names, flat: y's over the plot at the left, x's under the plot at the right. */
function names(rule: ScatterFrameRule, at: { plot: Box; env: Env }): SceneNode[] {
	const { plot, env } = at;
	const right = plot.x + plot.width;
	const name = (text: string, place: { x: number; y: number; anchor: "start" | "end" }) => ({
		kind: "text" as const,
		part: "axis-name",
		text: fitText(text, place.anchor === "end" ? right : env.width, NAME_FONT, env.measure),
		size: TYPE.tick,
		weight: 500,
		fill: MUTED,
		baseline: "hanging" as const,
		...place,
	});
	return [
		name(rule.y.label, { x: 0, y: plot.y - NAME_ROOM, anchor: "start" }),
		name(rule.x.label, { x: right, y: plot.y + plot.height + X_ROOM + 1, anchor: "end" }),
	];
}

/** The axis with only the ticks whose numbers are a line apart, from the bottom up. */
function spaced(axis: ValueAxis, place: Place): ValueAxis {
	let last = Number.POSITIVE_INFINITY;
	const ticks = axis.ticks.filter((value) => {
		const y = place(value);
		if (last - y < TYPE.tick + 2) return false;
		last = y;
		return true;
	});
	return { ...axis, ticks };
}

/** The room a value inset leaves on one side of an axis: never more than half its length. */
const insetOf = (biggest: number, length: number) => Math.min(biggest + 2, length / 2);

/** A plot lower than this has no room for dots worth reading. */
export const LOWEST = 24;

/** The chart in a picture with no room for a plot: its header alone, and what it would show. */
export function headerOnly(at: { header: Header; summary: string }, env: Env): Scene {
	return {
		width: env.width,
		height: env.height,
		plot: plotRoom(env, { header: at.header, top: 0 }),
		summary: at.summary,
		nodes: headerNodes(env, at.header),
		hover: { snap: "nearest", stops: [] },
	};
}

/** The plot's box with room above it for a legend this tall, before the y axis's numbers. */
export const plotRoom = (env: Env, at: { header: Header; top: number }) =>
	plotBox(env, at.header, { top: at.top + NAME_ROOM, bottom: BOTTOM, left: 0, right: 0 });

/** The frame of a scatter: both axes, their grids and names, and the plot between them. */
export function scatterFrame(rule: ScatterFrameRule, env: Env): ScatterFrame {
	const margins = { top: rule.top + NAME_ROOM, bottom: BOTTOM };
	const tall = plotBox(env, rule.header, { ...margins, left: 0, right: 0 }).height;
	const biggest = rule.sized ? Math.max(DOT, Math.min(LARGEST, tall / 8)) : DOT;
	const yAxis = axisOf(rule.ys, rule.y, tickCount(tall));
	const count = Math.max(2, Math.min(8, Math.floor(env.width / X_STEP)));
	const xAxis = axisOf(rule.xs, rule.x, count);
	const half = (value: number | undefined) =>
		value === undefined ? 0 : env.measure(rule.x.tick(value), TICK_FONT) / 2;
	const inset = biggest + 2;
	const left = Math.max(gutterOf(yAxis, rule.y.tick, env.measure), half(xAxis.ticks[0]) - inset);
	const right = Math.max(4, half(xAxis.ticks.at(-1)) - inset + 1);
	const plot = plotBox(env, rule.header, { ...margins, left: Math.ceil(left), right });
	const across = insetOf(biggest, plot.width);
	const up = insetOf(biggest, plot.height);
	const x = placeOn(xAxis, plot.x + across, plot.x + plot.width - across);
	const y = placeOn(yAxis, plot.y + plot.height - up, plot.y + up);
	const base = [
		...headerNodes(env, rule.header),
		...valueGrid(spaced(yAxis, y), { plot, place: y, tick: rule.y.tick }),
		...xGrid(xAxis, {
			plot,
			place: x,
			tick: rule.x.tick,
			measure: env.measure,
			min: 0,
			max: env.width,
		}),
		...names(rule, { plot, env }),
	];
	return { plot, xAxis, yAxis, x, y, biggest, base };
}
