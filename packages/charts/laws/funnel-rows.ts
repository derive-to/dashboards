import {
	type FunnelStep,
	keyOf,
	type Measure,
	pairKey,
	type Scene,
	type Value,
} from "../src/index";
import { noZero } from "./drawn";
import { countOf, decimalRate } from "./funnel-flow";
import { countsTheRest, LEAST_BAR, lengthsOff, rowsAstray, shownRows } from "./row-bars";
import { of, stopsOf } from "./scene";
import type { Datum } from "./scene-data";
import { barsFromZero, paintsOff, palette, wayIn } from "./scene-reads";

// What a funnel's laws read off its scene, from the scene alone: the shares written between its
// rows, the row marked as the largest drop, its bars' lengths, each paired with the step it
// stands for, and the colour its bars wear. The lengths owed are read from the steps given, never from what the scene drew.

/** A share as a text writes it: "↓ 49.7% continue" is 0.497; "<0.01%" is under 0.0001. */
type Written = { share: number; under: boolean };

/**
 * The share a text writes as a percent; null when it writes none. It reads English digits only
 * ("1,234.5%"), so the laws that use it draw in the fixed locale the arbitraries give; the table
 * of every kind checks a chart in another locale.
 */
function percentIn(text: string): Written | null {
	const found = /(<?)(\d[\d,]*(?:\.\d+)?)(?:E([−-]?\d+))?%/u.exec(text);
	if (found === null) return null;
	const power = Number((found[3] ?? "0").replace("−", "-"));
	const share = Number(`${(found[2] ?? "").replaceAll(",", "")}e${String(power - 2)}`);
	return { share, under: found[1] === "<" };
}

/**
 * The row whose line above it is at a height: the row of the step a share between two rows is
 * written for, read off the rows a pointer finds; -1 for a height between no two rows.
 */
const rowBelow = (scene: Scene) => {
	const stops = stopsOf(scene);
	return (y: number) =>
		stops.findIndex((s, at) => Math.abs(((stops[at - 1]?.y ?? Number.NaN) + s.y) / 2 - y) < 1e-6);
};

/**
 * Every step drawn that is not the one owed there (the first steps, in order), and every bar and
 * pale bar on no step's row or not under its step's key.
 */
export const stepsAstray = (scene: Scene, steps: readonly FunnelStep<Value>[]) =>
	rowsAstray(
		scene,
		steps.map((s, at) => ({ ...s, at })),
		["bar", "lost"],
	);

/** Whether a funnel says honestly which steps it left out, by the shared rule of rows (`countsTheRest`). */
export const restCounted = (scene: Scene, steps: readonly FunnelStep<Value>[]) =>
	countsTheRest(
		scene,
		steps.map((step) => keyOf(step)),
	);

/** The place of each row marked as the largest drop in the picture, read off where its words are. */
export const markedDrops = (scene: Scene): number[] =>
	of(scene, "leak", "text").map((node) => rowBelow(scene)(node.y));

/**
 * Whether a share is written truly: within a tenth of itself, as every number is (a share too
 * small for a float is read by its parts), and written as nothing only when it is nothing; or,
 * under a hundredth of a percent and above nothing, as under that.
 */
function closeTo(written: Written, part: number, whole: number): boolean {
	const rate = decimalRate(part, whole);
	if (written.under) return part > 0 && rate < written.share;
	const { share } = written;
	const near =
		Math.abs(share - rate) <= 0.1 * rate * (1 + 1e-9) || (rate === 0 && part > 0 && share > 0);
	const matchesZero = (share === 0) === (part === 0);
	return Number.isFinite(rate) && near && matchesZero;
}

/**
 * Every share written between two rows that is not the share the lower row's step kept of the
 * upper's as it is written, or whose arrow does not point the way its
 * own number reads against 100% (no arrow at 100%). A share that is not nothing is never
 * written as nothing, and is within a tenth of itself, as every number is. A share
 * written where its two steps do not both have a value, the upper above zero, is wrong too.
 * Read from the drawn text alone.
 */
export function ratesMiswritten(scene: Scene, steps: readonly FunnelStep<Value>[]): string[] {
	const between = rowBelow(scene);
	return [...of(scene, "rate", "text"), ...of(scene, "leak", "text")].flatMap((node) => {
		const i = between(node.y);
		const value = countOf(steps[i]);
		const before = countOf(steps[i - 1]);
		const written = percentIn(node.text);
		if (value === null || before === null || before <= 0 || written === null) return [node.text];
		const close = closeTo(written, value, before);
		return close && wayIn(node.text) === Math.sign(written.share - 1) ? [] : [node.text];
	});
}

/**
 * Whether the step at a place has a rate: it and the step before it have a count, the one
 * before above zero, and the share between them is a number a float can hold.
 */
function rated(steps: readonly FunnelStep<Value>[], i: number): boolean {
	const value = countOf(steps[i]);
	const before = countOf(steps[i - 1]);
	return (
		value !== null && before !== null && before > 0 && Number.isFinite(decimalRate(value, before))
	);
}

/**
 * The place (the lower row's) of each pair of steps drawn that has a rate and no rate written
 * between its rows. A funnel that writes any rate owes every one; `must` owes them whether it
 * wrote any or not (a funnel with the room for them).
 */
export function ratesMissing(
	scene: Scene,
	steps: readonly FunnelStep<Value>[],
	must = false,
): number[] {
	const between = rowBelow(scene);
	const written = [...of(scene, "rate", "text"), ...of(scene, "leak", "text")].map((node) =>
		between(node.y),
	);
	if (written.length === 0 && !must) return [];
	return stopsOf(scene).flatMap((_stop, i) =>
		i > 0 && rated(steps, i) && !written.includes(i) ? [i] : [],
	);
}

/** The key a pale bar is paired by: its step's own, standing for the count of the step before. */
const beforeKey = (key: string) => pairKey(key, "before");

/**
 * The lengths a funnel owes, from the steps given: a bar for every step drawn (the first, as
 * many as a pointer finds) that has a count, and a pale bar, keyed as the step before, for each
 * of those whose step before has one too.
 */
function stepsOwed(scene: Scene, steps: readonly FunnelStep<Value>[]): Datum[] {
	// The steps drawn are the first, as many as a pointer finds: a prefix, so each keeps its place.
	return shownRows(steps, scene).rows.flatMap((step, i) => {
		const value = countOf(step);
		const prior = i === 0 ? null : countOf(steps[i - 1]);
		if (value === null) return [];
		const key = keyOf(step);
		return [{ key, value }, ...(prior === null ? [] : [{ key: beforeKey(key), value: prior }])];
	});
}

/**
 * Every way a funnel's bars break "a bar's length is its step's count on one scale from zero":
 * each bar read whole from the zero line (`barsFromZero`: one that starts off it is a fault,
 * wherever it ends) and paired by the key it carries, a pale bar as the count of the step
 * before. What is owed is worked out from the steps (`stepsOwed`) before the scene is looked
 * at, so a funnel with no zero line owes its bars still. A bar missing or one too many is a
 * failure.
 */
export function stepsOffData(scene: Scene, steps: readonly FunnelStep<Value>[], reads: Measure) {
	const data = stepsOwed(scene, steps);
	const [zero] = of(scene, "zero", "line");
	if (zero === undefined) return noZero(data);
	const from = { zero: zero.x1, least: LEAST_BAR };
	const bars = barsFromZero(of(scene, "bar", "rect"), from);
	const lost = barsFromZero(of(scene, "lost", "rect"), from);
	const marks = [
		...bars.marks,
		...lost.marks.map(({ key, at }) => ({ key: key === undefined ? key : beforeKey(key), at })),
	];
	return [
		...bars.adrift,
		...lost.adrift,
		...lengthsOff(marks, data, { values: steps.map((step) => countOf(step)), reads }),
	];
}

/**
 * Every colour a funnel's bars wear that the chart does not owe: every step is one thing counted
 * further along, so each bar and each pale bar under it wears the chart's own colour, the
 * palette's at its `slot` (the first place when it has none).
 */
export const barsMispainted = (scene: Scene, steps: readonly FunnelStep<Value>[], slot?: number) =>
	paintsOff(scene, [{ keys: steps.map((step) => keyOf(step)) }], palette(slot ?? 0));
