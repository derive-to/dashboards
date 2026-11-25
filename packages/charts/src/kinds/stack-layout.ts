import { exactText, type Reading } from "../data/digits";
import { shareMeasure } from "../data/shares";
import type { Env, Header, Measure, Reads } from "../data/types";
import { tickTexts, X_ROOM } from "../marks/axes";
import {
	cappedLegend,
	firstLegend,
	type Legend,
	type LegendItem,
	underHeader,
} from "../marks/legend";
import { MORE_ROOM } from "../marks/more";
import {
	lengthsOn,
	type Place,
	placeOn,
	ticksAcross,
	type ValueAxis,
	valueAxis,
} from "../scale/value";
import type { Box } from "../scene/types";
import { LINE, TEXT } from "../theme";
import {
	barThick,
	hasRoom,
	keptRows,
	type Reach,
	ROW,
	type RowFrame,
	type RowRule,
	reachOf,
	rowFrame,
	rowPlot,
	type Slotted,
	slotted,
} from "./row-chart";
import type { StackArrange } from "./stack-data";
import { partingsOf } from "./stack-places";
import type { Bar, Split } from "./stack-split";

// Where a stack's marks go: the legend naming the parts under the header, the rows in the
// shared row frame under it, and how a value is read along a row. Stacked bars with a total are
// read by the total written past each bar's end, as ranked bars are: in full, else short, else
// not at all, never swapped for an axis, so the height asked for is the same whichever rows fit.
// Where the bars are shares, stand side by side, or no row has a total, a light axis along the
// foot gives the scale. When the
// rows do not all fit, the first are drawn and a line counts the rest; under everything, a line
// names the values that have no mark. With no room for the legend, nothing is drawn in colour.

export type StackLayout = {
	legend: Legend | undefined;
	frame: RowFrame;
	reach: Reach;
	/** A value's place along a row: a length, or a share of the whole width. */
	x: Place;
	/** The axis along the foot, when the bars are not read by their totals. */
	axis: ValueAxis | undefined;
	/** How a total is written past its bar's end; none when the totals are not written. */
	write: ((total: Reading) => string) | undefined;
	kept: Slotted<Bar>[];
	/** The slot of the line that counts the rows left out, and its middle's height. */
	moreSlot: number;
	moreY: number;
	/** Whether any row has a value to draw. */
	drawn: boolean;
	plot: Box;
	/** How thick a row's bar is: its stack, or its parts side by side together. */
	thick: number;
	/** The middle of the line that names the values with no mark. */
	noteY: number;
};

/** What a stack is laid out by. */
export type StackRule = {
	header: Header;
	arrange: StackArrange;
	measure: Measure;
	/** How a share reads along the axis of a stack of shares. */
	shares: Reads;
	env: Env;
};

/** How a share reads along the axis of a stack of shares: a percent of the whole, named so. */
export const sharesOf = (measure: Measure, env: Env): Reads =>
	shareMeasure(measure.label, env.locale);

/** How thick a part's own bar is at most when the parts stand side by side: thin, so a row of six stays a row. */
const PART_MOST = 9;
/** The room between two parts' bars side by side: the hair of surface between two marks that touch. */
const HAIR = 1;

/** How thick a row's parts side by side are together at most. */
const groupMost = (parts: number) => parts * PART_MOST + Math.max(0, parts - 1) * HAIR;

/**
 * The row rule: under the legend, over the axis and the line naming what has no mark. Parts
 * side by side ask for a taller row than a bar does, so each keeps its thickness.
 */
function rowRule(
	split: Split,
	at: { rule: StackRule; legend: Legend | undefined; axis: boolean },
): RowRule {
	const named =
		split.dropped.length > 0 ||
		split.bars.some((bar) => bar.unseen.length > 0 || bar.zero.length > 0);
	const note = named ? MORE_ROOM : 0;
	const most =
		at.rule.arrange === "grouped"
			? Math.max(ROW.most, groupMost(split.columns.length) + ROW.between)
			: ROW.most;
	return {
		header: at.rule.header,
		above: at.legend?.height ?? 0,
		below: (at.axis ? X_ROOM : 0) + note,
		most,
	};
}

/** The values an axis along the foot reaches: every length of a stack, the whole of a share, every value side by side. */
function valuesOf(split: Split, arrange: StackArrange): number[] {
	if (arrange === "share") return [0, 1];
	if (arrange === "stacked") return [0, ...split.bars.map((bar) => bar.length)];
	return split.bars.flatMap((bar) => bar.cells.flatMap((c) => (c.value === null ? [] : [c.value])));
}

/**
 * The axis along the foot, and the stretch the bars run, inset so its end numbers are written
 * whole. Stacked, the scale ends short of it by the most partings a row has, so every bar ends
 * inside it.
 */
function axisOf(split: Split, frame: RowFrame, rule: StackRule) {
	const { env } = rule;
	const reads = rule.arrange === "share" ? rule.shares : rule.measure;
	const base = reachOf(frame, [], { env });
	const axis = valueAxis(valuesOf(split, rule.arrange), {
		zero: "always",
		count: ticksAcross(base.to - base.from),
		reads,
	});
	const tick = tickTexts(axis, reads);
	const half = (value: number) => Math.ceil(env.measure(tick(value), TEXT.tick) / 2) + 1;
	const from = Math.max(base.from, frame.names + half(axis.min));
	const to = Math.max(from + 1, Math.min(base.to, env.width - half(axis.max)));
	const end = Math.max(from + 1, to - partingsOf(split.bars, rule.arrange));
	return { axis, reach: { from, to, fits: true }, x: placeOn(axis, from, end) };
}

/** The scale of the stacks' lengths over a stretch, ending short of it by the most partings a row has. */
const stackedOn = (split: Split, reach: Reach) =>
	lengthsOn(
		valuesOf(split, "stacked"),
		reach.from,
		Math.max(reach.from + 1, reach.to - partingsOf(split.bars, "stacked")),
	);

/** The totals written past the bars' ends, in full where they have room, else short; none when neither has. */
function totalsOf(split: Split, frame: RowFrame, rule: StackRule) {
	// Only the rows there is room for are drawn, so only their totals ask for room past the bars.
	const drawn = keptRows(split.bars, frame.shown, () => false);
	const totals = drawn.flatMap((bar) => (bar.total === null ? [] : [bar.total]));
	// In full with every digit a total has; short, by its number.
	const { measure } = rule;
	const full = (total: Reading) => exactText(total.value, total.digits, measure);
	const short = (total: Reading) => measure.tick(total.value);
	const writes = rule.arrange === "stacked" && totals.length > 0 ? [full, short] : [];
	return writes
		.map((write) => ({
			write,
			reach: reachOf(
				frame,
				totals.map((t) => write(t)),
				{ env: rule.env },
			),
		}))
		.map(({ write, reach }) => ({ write, reach, x: stackedOn(split, reach) }))
		.find(({ reach }) => reach.fits);
}

/** The frame the rows are laid in, under a legend and over an axis or not. */
const frameOf = (
	split: Split,
	at: { rule: StackRule; legend: Legend | undefined; axis: boolean },
) =>
	rowFrame(
		split.bars.map((bar) => bar.label),
		rowRule(split, at),
		at.rule.env,
	);

/**
 * Whether the bars are read by their totals, from the data alone: stacked, and some row has a
 * total. Then no axis is drawn whichever rows fit, and the totals are written past the bars'
 * ends in full, else short, else not at all, as ranked bars write their numbers; so the height
 * the chart asks for never hangs on which rows had room. Else an axis along the foot gives the
 * scale.
 */
const byTotals = (split: Split, rule: StackRule) =>
	rule.arrange === "stacked" && split.bars.some((bar) => bar.total !== null);

/** The stretch the bars run with no numbers past them, read on the stacks' lengths. */
function bareOf(split: Split, frame: RowFrame, rule: StackRule) {
	const reach = reachOf(frame, [], { env: rule.env });
	return { reach, x: stackedOn(split, reach) };
}

/**
 * How a value is read along the rows: by the totals past the bars (written as they fit, or
 * not at all), or on an axis along the foot; and the frame the rows are laid in for it.
 */
function scaleOf(split: Split, rule: StackRule, legend: Legend | undefined) {
	const read = byTotals(split, rule);
	const frame = frameOf(split, { rule, legend, axis: !read });
	if (!read) {
		const ruled = axisOf(split, frame, rule);
		return { frame, scale: ruled, axis: ruled.axis, totals: undefined };
	}
	const totals = totalsOf(split, frame, rule);
	return { frame, scale: totals ?? bareOf(split, frame, rule), axis: undefined, totals };
}

/** Where the rows go, how a value is read along them, and which are drawn, under a legend. */
function arranged(split: Split, rule: StackRule, legend: Legend | undefined): StackLayout {
	const { frame, scale, axis, totals } = scaleOf(split, rule, legend);
	const slots = slotted(
		split.bars,
		keptRows(split.bars, frame.shown, () => false),
	);
	const plot = rowPlot(frame, scale.reach, slots.kept.length);
	const foot = plot.y + plot.height + (axis === undefined ? 0 : X_ROOM);
	const moreY = axis === undefined ? frame.middle(slots.moreSlot) : foot + frame.rowHeight / 2;
	const left = slots.kept.length < split.bars.length ? frame.rowHeight : 0;
	const parts = split.columns.length;
	return {
		legend,
		frame,
		reach: scale.reach,
		x: scale.x,
		axis,
		write: totals?.write,
		...slots,
		moreY,
		drawn: split.bars.some((bar) =>
			bar.cells.some((c) => c.value !== null && (c.value > 0 || rule.arrange === "grouped")),
		),
		plot,
		thick:
			rule.arrange === "grouped"
				? Math.min(groupMost(parts), Math.max(1, frame.rowHeight - ROW.between))
				: barThick(frame.rowHeight),
		noteY: foot + left + MORE_ROOM / 2,
	};
}

/**
 * Whether a legend that names the first `named` parts names every part the rows drawn wear: a
 * part a row draws a segment of (side by side, a bar), whose column is past them, is a colour
 * nothing on screen names.
 */
function namesAll(layout: StackLayout, named: number, arrange: StackArrange): boolean {
	const worn = (value: number | null) => value !== null && (arrange === "grouped" || value > 0);
	return layout.kept.every(({ row }) =>
		row.cells.every((cell, column) => column < named || !worn(cell.value)),
	);
}

/**
 * Where a stack's marks go: under the legend in the house's rows, else in one, whichever first
 * leaves room for a row and names every colour the rows it draws wear; with room for neither,
 * laid out with no legend, which the chart takes as no room (it never draws colours it cannot
 * name, and says it is too small to draw).
 */
export function layoutOf(split: Split, rule: StackRule, items: readonly LegendItem[]): StackLayout {
	const fits = (legend: Legend | undefined) => {
		const made = arranged(split, rule, legend);
		return (
			legend !== undefined &&
			hasRoom(made.frame, made.reach, made.drawn) &&
			namesAll(made, legend.named, rule.arrange)
		);
	};
	// The most rows a legend may take: one a part, and no more than the picture's height holds.
	const most = Math.min(items.length, Math.floor(rule.env.height / LINE.name));
	const legend = firstLegend(
		(rows) => cappedLegend(items, { ...underHeader(rule.header, rule.env), rows, env: rule.env }),
		(made) => fits(made),
		most,
	);
	return arranged(split, rule, legend);
}
