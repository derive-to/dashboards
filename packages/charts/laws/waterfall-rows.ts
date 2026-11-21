import type { Env, Measure, Points, Scene, Value, WaterfallStep } from "../src/index";
import { keyOf, MUTED } from "../src/index";
import { settled } from "./arbitraries";
import { barsOnRows, LEAST_BAR, lengthsOff, rowsAstray, shownRows } from "./row-bars";
import { asBounds, of, overlap, stopsOf, textBoxes } from "./scene";
import { barsFromZero, paintFor, signFor, signIn, wayAsWritten } from "./scene-reads";

// What the waterfall's laws read off a scene, and work out apart from the chart: the running
// total, where each bar starts, the way each change went (so its sign, its colour, how a share's
// is written), and which rows are drawn. A bar on no row drawn is reported, never left out.

/** The places in the data of the rows drawn with room for `count`: the first, a closing total. */
function firstThatFit(steps: readonly WaterfallStep<Value>[], count: number): number[] {
	const closes = steps.at(-1)?.kind === "total" && count < steps.length && count > 0;
	const head = Array.from({ length: closes ? count - 1 : count }, (_v, i) => i);
	return closes ? [...head, steps.length - 1] : head;
}

/** The steps in the order a waterfall draws them, each with its place in the data. */
const inOrder = (scene: Scene, steps: readonly WaterfallStep<Value>[]) =>
	firstThatFit(steps, stopsOf(scene).length).flatMap((at) => {
		const s = steps[at];
		return s === undefined ? [] : [{ ...s, at }];
	});

/** The place in the data of each row drawn, top to bottom, by the shared rule (`shownRows`). */
const placesOf = (scene: Scene, steps: readonly WaterfallStep<Value>[]) =>
	shownRows(inOrder(scene, steps), scene).rows.map((row) => row.at);

/** Each bar with the place in the data of the row it is on. */
const bars = (scene: Scene, steps: readonly WaterfallStep<Value>[]) =>
	barsOnRows(scene, placesOf(scene, steps)).placed;

/**
 * Every row drawn that is not the step owed there (the first that fit, and a closing total), and
 * every bar on no row drawn or not under its row's key.
 */
export const astray = (scene: Scene, steps: readonly WaterfallStep<Value>[]) =>
	rowsAstray(scene, inOrder(scene, steps));

/**
 * The running total before and after each step, worked out here apart from the chart's own: a
 * missing value changes nothing, a total sets the running total, a change moves it.
 */
export function walk(steps: readonly WaterfallStep<Value>[]) {
	const after: number[] = [];
	for (const s of steps) {
		const running = after.at(-1) ?? 0;
		const v = settled(s.value);
		after.push(v === null ? running : s.kind === "total" ? v : running + v);
	}
	const before = steps.map((s, i) => (s.kind === "total" ? 0 : (after[i - 1] ?? 0)));
	return { before, after };
}

/** Where a bar's data end is in pixels, by which way it runs. */
const dataEnd = (bar: { x: number; width: number }, from: number, to: number) =>
	to > from ? bar.x + bar.width : bar.x;

/** A step's change, when it is a change with a value. */
const changeOf = (s: WaterfallStep<Value> | undefined) =>
	s === undefined || s.kind === "total" ? null : settled(s.value);

/** Whether a step has a value to draw. */
const valued = (s: WaterfallStep<Value> | undefined) => settled(s?.value ?? null) !== null;

/** Every bar drawn for a step that has no value. */
export const emptyBars = (scene: Scene, steps: readonly WaterfallStep<Value>[]) =>
	bars(scene, steps).filter(({ index }) => !valued(steps[index]));

/** How far two places along a row may be apart and be one place. */
const JOINED = 1e-6;

/**
 * Each change, by its key, that does not start where the bar of the step before it ends: of the
 * changes drawn right under the bar before them, both longer than their least width.
 */
export function seams(scene: Scene, steps: readonly WaterfallStep<Value>[]): string[] {
	const drawn = new Map(bars(scene, steps).map(({ bar, index }) => [index, bar]));
	const { before, after } = walk(steps);
	return [...drawn].flatMap(([i, bar]) => {
		const value = changeOf(steps[i]);
		const prior = drawn.get(i - 1);
		if (value === null || prior === undefined || Math.min(bar.width, prior.width) <= LEAST_BAR)
			return [];
		const start = value > 0 ? bar.x : bar.x + bar.width;
		const gap = Math.abs(start - dataEnd(prior, before[i - 1] ?? 0, after[i - 1] ?? 0));
		return gap < JOINED ? [] : [`${String(bar.key)} starts ${String(gap)} from the bar before it`];
	});
}

/**
 * Each total's bar that does not stand on the zero line, read whole by the one reader of a bar
 * from zero (`barsFromZero`, rule 58): by its key and how far off it starts. A chart with a
 * total to draw and no zero line is a fault too.
 */
export function offZero(scene: Scene, steps: readonly WaterfallStep<Value>[]): string[] {
	const totals = bars(scene, steps).flatMap(({ bar, index }) =>
		steps[index]?.kind === "total" && valued(steps[index]) ? [bar] : [],
	);
	const zero = of(scene, "zero", "line")[0]?.x1;
	if (zero === undefined) return totals.length === 0 ? [] : ["no zero line"];
	return barsFromZero(totals, { zero, least: LEAST_BAR }).adrift;
}

/**
 * Every way a waterfall's bars break "a bar's length is its step's on one scale": a change's
 * the running total's move over it, a total's its value from zero, read by `lengthsOff` and
 * paired by the key each bar carries. Owed, from the steps given: a bar for every row drawn
 * that has a value. A bar missing or one too many is a failure.
 */
export function lengthsOffData(
	scene: Scene,
	steps: readonly WaterfallStep<Value>[],
	reads: Measure,
) {
	const { before, after } = walk(steps);
	const marks = of(scene, "bar", "rect").map((bar) => ({ key: bar.key, at: bar.width }));
	const data = placesOf(scene, steps).flatMap((i) => {
		const s = steps[i];
		const length = Math.abs((after[i] ?? 0) - (before[i] ?? 0));
		return s !== undefined && valued(s) ? [{ key: keyOf(s), value: length }] : [];
	});
	const ends = steps.flatMap((s, i) => (valued(s) ? [before[i] ?? 0, after[i] ?? 0] : []));
	return lengthsOff(marks, data, { values: ends, reads });
}

/** What a change is read by: the measure, the host's points writer, the chart's own colour. */
export type Read = { measure: Measure; points: Points | undefined; own: string };

/**
 * The way a change given went, by the library's rule (`wayAsWritten`): a change in a share is
 * read off the two running totals it runs between, so it went none when they read alike or its
 * points read as the points of none; any other change is the step's own, from zero to its value,
 * whatever the running total rounds it to.
 */
export function wayOwed(
	steps: readonly WaterfallStep<Value>[],
	i: number,
	at: Pick<Read, "measure" | "points">,
): number {
	const { measure, points } = at;
	if (measure.share !== true) return wayAsWritten(0, changeOf(steps[i]) ?? 0, measure);
	const { before, after } = walk(steps);
	return wayAsWritten(before[i] ?? 0, after[i] ?? 0, measure, points);
}

/** Each bar with its place in the data and the number written beside it, when one is. */
function beside(scene: Scene, steps: readonly WaterfallStep<Value>[]) {
	const numbers = of(scene, "value", "text");
	return bars(scene, steps).map(({ bar, index }) => {
		const text = numbers.find((n) => Math.abs(n.y - (bar.y + bar.height / 2)) < 1e-6)?.text;
		return { bar, index, text };
	});
}

/** Each change drawn with its number written beside it: its place in the data, and the number. */
const changeLabels = (scene: Scene, steps: readonly WaterfallStep<Value>[]) =>
	beside(scene, steps).flatMap(({ index, text }) =>
		changeOf(steps[index]) === null || text === undefined ? [] : [{ index, text }],
	);

/**
 * Every change written with a sign that is not the way the change given went, as the law works
 * it out: "+$20" for a churn of 20 is a fault, as is a sign on a change that reads as none. A
 * share's change with no points writer is written as its two values, and has no sign to read.
 */
export const signsOffData = (scene: Scene, steps: readonly WaterfallStep<Value>[], at: Read) =>
	at.measure.share === true && at.points === undefined
		? []
		: changeLabels(scene, steps)
				.filter(({ index, text }) => signIn(text) !== wayOwed(steps, index, at))
				.map(({ text }) => text);

/**
 * Every change in a share not written as the law says: the host's points of how far the running
 * total moved over it, with the sign of the way it went, never a percent; or, with no points
 * writer, its two running totals.
 */
export function sharesMiswritten(scene: Scene, steps: readonly WaterfallStep<Value>[], at: Read) {
	const { before, after } = walk(steps);
	const { text } = at.measure;
	const owed = (i: number) => {
		const size = at.points?.(Math.abs((after[i] ?? 0) - (before[i] ?? 0)));
		const sign = signFor(wayOwed(steps, i, at));
		return size === undefined ? `${text(before[i] ?? 0)} → ${text(after[i] ?? 0)}` : sign + size;
	};
	const labels = at.measure.share === true ? changeLabels(scene, steps) : [];
	return labels.filter(
		(l) => l.text !== owed(l.index) || (at.points !== undefined && l.text.includes("%")),
	);
}

/**
 * The colour a bar should wear: a total the quiet grey; a change the chart's own colour when no
 * way is better, else green or red by the way it went (`wayOwed`), grey when it reads as none
 * or its number is not written, as nothing then says which way.
 */
function wanted(steps: readonly WaterfallStep<Value>[], i: number, written: boolean, at: Read) {
	if (steps[i]?.kind === "total") return MUTED;
	return paintFor(written ? wayOwed(steps, i, at) : 0, at.measure.better, at.own);
}

/** Every bar whose colour is not the one the change given calls for. */
export const miscoloured = (scene: Scene, steps: readonly WaterfallStep<Value>[], at: Read) =>
	beside(scene, steps).filter(
		({ bar, index, text }) =>
			bar.fill !== wanted(steps, index, text !== undefined, at) || bar.opacity !== undefined,
	);

/** Whether a hairline runs across the line that counts the rows left out. */
export const joinsAcrossGap = (scene: Scene) => {
	const more = of(scene, "more", "text")[0];
	return of(scene, "join", "line").some(
		(n) => more !== undefined && Math.min(n.y1, n.y2) < more.y && Math.max(n.y1, n.y2) > more.y,
	);
};

/**
 * Every hairline that does not run between two rows with a value: the row just above it and
 * the row just below it must both have one, or the hairline says a change it does not know.
 */
export function joinsPastNoValue(scene: Scene, steps: readonly WaterfallStep<Value>[]) {
	const stops = stopsOf(scene);
	const rows = placesOf(scene, steps);
	return of(scene, "join", "line").filter((line) => {
		const above = stops.findLastIndex((s) => s.y < Math.min(line.y1, line.y2));
		const below = stops.findIndex((s) => s.y > Math.max(line.y1, line.y2));
		return [above, below].some((at) => !valued(steps[rows[at] ?? -1]));
	});
}

/** Every value written over a bar of the scene. */
export const valuesOnBars = (scene: Scene, env: Env) => {
	const all = of(scene, "bar", "rect").map((bar) => asBounds(bar));
	return textBoxes(scene, env.measure)
		.filter((t) => t.part === "value" && all.some((bar) => overlap(t.box, bar)))
		.map((t) => t.text);
};
