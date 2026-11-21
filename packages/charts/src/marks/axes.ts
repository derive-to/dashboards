import type { Place, ValueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import { type TextMeasurer, widest } from "../text/measure";
import { INK, LINE, MARK, RULE, SPACE, TEXT } from "../theme";

// Axes are quiet: level hairlines and their numbers, no axis line, no tick marks. Zero is the
// one line that is heavier, since it is the one that means something. An axis is given how its
// measure reads (`reads`), not a formatter, so every axis picks its numbers' form the same way;
// `measure` here is always the text measurer, as it is on `Env`.

/** The room the labels under a plot take: the gap above them, their height, and a little under. */
export const X_ROOM = SPACE.under + LINE.tick;

import type { Reads } from "../data/types";

/**
 * How an axis's ticks read: the measure's short form, in the unit the axis steps in when it
 * names one, unless that reads two ticks alike (1M, 1M for values a few hundred apart), in
 * which case its full form.
 */
export function tickTexts(axis: ValueAxis, reads: Reads | undefined): (value: number) => string {
	if (reads === undefined) return String;
	const { unit } = axis;
	const tick = (value: number) => reads.tick(value, unit);
	const short = axis.ticks.map((t) => tick(t));
	return new Set(short).size === short.length ? tick : reads.text;
}

/** The left margin a value axis needs: its widest label and the gutter. */
export function gutterOf(axis: ValueAxis, reads: Reads | undefined, measure: TextMeasurer): number {
	const tick = tickTexts(axis, reads);
	const texts = axis.ticks.map((t) => tick(t));
	return Math.ceil(widest(texts, TEXT.tick, measure)) + SPACE.gutter;
}

export type ValueGridAt = {
	plot: Box;
	place: Place;
	reads: Reads | undefined;
	/** False for a grid whose numbers another plot beside it already names. */
	numbers?: boolean;
};

/**
 * A level hairline at each tick, and each tick's number at its left, written by the rule of
 * every value axis (`writtenOf`): a number left out keeps its hairline.
 */
export function valueGrid(axis: ValueAxis, at: ValueGridAt): SceneNode[] {
	const { plot, place } = at;
	const tick = tickTexts(axis, at.reads);
	const texts = axis.ticks.map((value) => tick(value));
	const named = axis.ticks.map((value, i) => ({ value, text: texts[i] ?? "" }));
	// Read upward, from the lowest tick: how far up the plot a number sits.
	const written = new Set(
		at.numbers === false
			? []
			: writtenOf(named, {
					place: (one) => -place(one.value),
					half: () => TEXT.tick.size / 2,
					min: Number.NEGATIVE_INFINITY,
					max: Number.POSITIVE_INFINITY,
				}),
	);
	return named.flatMap((one): SceneNode[] => [
		{
			kind: "line",
			part: "grid",
			x1: plot.x,
			x2: plot.x + plot.width,
			y1: place(one.value),
			y2: place(one.value),
			stroke: RULE,
			opacity: MARK.grid,
		},
		...(written.has(one)
			? [
					{
						kind: "text" as const,
						part: "tick" as const,
						x: plot.x - SPACE.gutter,
						y: place(one.value),
						text: one.text,
						...TEXT.tick,
						anchor: "end" as const,
						baseline: "middle" as const,
					},
				]
			: []),
	]);
}

export type ZeroAt = {
	plot: Box;
	place: Place;
	/** For a value axis along the bottom: the line stands upright. */
	upright?: boolean;
	/** The stretch of the plot the line runs, across its length; the whole plot when left out. */
	span?: { from: number; to: number };
};

/** Where a line across the plot at a place runs: level, or upright along its span. */
function across(place: number, at: ZeroAt) {
	const { plot } = at;
	const from = at.span?.from;
	const to = at.span?.to;
	return at.upright === true
		? { x1: place, x2: place, y1: from ?? plot.y, y2: to ?? plot.y + plot.height }
		: { x1: from ?? plot.x, x2: to ?? plot.x + plot.width, y1: place, y2: place };
}

/**
 * Where zero stands, held inside the plot: zero's own place when the axis has it, else the
 * plot's edge nearest it. What a wash under a line runs down to, and what bars side by side
 * stand on, on an axis that leaves zero out.
 */
export const zeroIn = (plot: Box, place: Place) =>
	Math.min(plot.y + plot.height, Math.max(plot.y, place(0)));

/** Where zero sits, when it is on the axis: what a wash under a line fills down to, else none. */
export const zeroOn = (axis: Pick<ValueAxis, "min" | "max">, place: Place): number | undefined =>
	axis.min > 0 || axis.max < 0 ? undefined : place(0);

/** The zero line, when zero is on the axis: drawn over the marks that stand on it. */
export function zeroLine(axis: Pick<ValueAxis, "min" | "max">, at: ZeroAt): SceneNode[] {
	if (axis.min > 0 || axis.max < 0) return [];
	const ends = across(at.place(0), at);
	return [{ kind: "line", part: "zero", ...ends, stroke: INK, opacity: MARK.zero }];
}

/** A label under the plot at `x`: centred on it, or set from it. */
export function tickUnder(
	tick: { x: number; text: string },
	plot: Box,
	anchor: "start" | "middle" | "end" = "middle",
): SceneNode {
	return {
		kind: "text",
		part: "tick",
		x: tick.x,
		y: plot.y + plot.height + SPACE.under,
		text: tick.text,
		...TEXT.tick,
		anchor,
		baseline: "hanging",
	};
}

/** Labels under the plot, each centred on its place. */
export function labelsUnder(ticks: readonly { x: number; text: string }[], plot: Box): SceneNode[] {
	return ticks.map((tick) => tickUnder(tick, plot));
}

/**
 * The numbers written along a value axis, up its side or along its foot: one number alone
 * gives no scale, and may name an end nothing is near, so then none is written.
 */
export const scaled = <T>(numbers: readonly T[]): readonly T[] =>
	numbers.length === 1 ? [] : numbers;

/**
 * The labels along an axis that can be read, in order: each clear of the one before by the
 * house gap, and inside its room; one that is not is left out, though its hairline stays.
 * `half` is half of a label's extent along the axis: its width across, its height down.
 */
function readable<T>(
	labels: readonly T[],
	at: { place: (label: T) => number; half: (label: T) => number; min: number; max: number },
): T[] {
	let end = Number.NEGATIVE_INFINITY;
	return labels.filter((label) => {
		const from = at.place(label) - at.half(label);
		const to = at.place(label) + at.half(label);
		if (from < Math.max(end + SPACE.ticks, at.min) || to > at.max) return false;
		end = to;
		return true;
	});
}

/** Where a label sits along an axis and how far it reaches, and the room the labels have. */
type Along<T> = Parameters<typeof readable<T>>[1];

/**
 * The ticks whose numbers a value axis writes, in order along it, up a plot's side or along its
 * foot: a number that reads the same as the one before it (values too fine for the measure to
 * tell apart) is not written twice, one with no room clear of the last written, or outside the
 * axis's room, is left out, and when only one would be left none is written.
 */
export const writtenOf = <T extends { text: string }>(
	ticks: readonly T[],
	at: Along<T>,
): readonly T[] =>
	scaled(
		readable(
			ticks.filter((one, i) => one.text !== ticks[i - 1]?.text),
			at,
		),
	);
