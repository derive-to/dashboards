import {
	keyOf,
	type Measure,
	type Named,
	type Part,
	type Scene,
	type SceneNode,
} from "../src/index";
import { reach } from "./drawn";
import { apart, of, stopsOf } from "./scene";
import { type Datum, offScale, type Placed } from "./scene-data";

// What the laws of every chart of rows read off a scene, worked out from the scene alone: which
// rows of the data it drew (ranked bars, a dumbbell, a funnel, a waterfall, a grid), which row
// a bar lying down is drawn on, whether every bar is drawn to one scale, and whether the chart
// says honestly which rows it left out. A bar that cannot
// be matched to its row is a fault, never left out. What one kind alone reads is in its own
// file (`funnel-rows.ts`, `waterfall-rows.ts`).

// A chart of rows shows the first rows that fit. How many rows are owed is taken from the scene
// (as many as it has stops, or names, for); which rows, and their values, from the rows given,
// in the chart's order. A row drawn where another is owed is a failure, never taken as owed.

/** The rows a chart shows, and every place where it shows a row other than the one owed there. */
export type Shown<Row> = { rows: Row[]; astray: string[] };

/**
 * The rows of `given` (already in the chart's order) that a scene drew: the first, as many as
 * it has stops, each checked to be the row its stop names by key. A stop that names another row,
 * or no row given, is in `astray` for the caller to report. `named` is the key of each row drawn,
 * top to bottom, when the hover stops are not one a row (a grid's stops are its cells).
 */
export function shownRows<Row extends Named>(
	given: readonly Row[],
	scene: Scene,
	named: readonly string[] = stopsOf(scene).map((stop) => stop.key),
): Shown<Row> {
	const astray = named.flatMap((key, i) => {
		const row = given[i];
		if (row === undefined) return [`${key} is drawn past the rows given`];
		return keyOf(row) === key ? [] : [`${key} is drawn where ${keyOf(row)} is owed`];
	});
	return { rows: given.slice(0, named.length), astray };
}

/** Whether `some` are among `all`, in the same order. */
function inOrder(some: readonly string[], all: readonly string[]): boolean {
	let from = 0;
	return some.every((key) => {
		const at = all.indexOf(key, from);
		from = at + 1;
		return at !== -1;
	});
}

/** The keys of `all` not among `drawn`, each as many times as it is owed and not drawn. */
function notDrawn(all: readonly string[], drawn: readonly string[]): string[] {
	const left = [...drawn];
	return all.filter((key) => {
		const at = left.indexOf(key);
		if (at === -1) return true;
		left.splice(at, 1);
		return false;
	});
}

/** Whether two lists hold the same keys, as many times each. */
export const sameKeys = (a: readonly string[], b: readonly string[]) =>
	JSON.stringify(a.toSorted()) === JSON.stringify(b.toSorted());

/**
 * Whether a line names what was left out, as the words are written out here and not read from
 * the code: "Not shown: " and the first few by name, each set apart (at least one, as many as
 * the line has room for), then how many more; where not one name fits, how many in all ("14 not
 * drawn"); or, where the width cut even that, the start of the first name's line, ending in an
 * ellipsis.
 */
export function namesLeft(text: string | undefined, left: readonly { label: string }[]): boolean {
	const named = (count: number) => {
		const more = left.length - count;
		return `Not shown: ${[...left.slice(0, count).map((t) => apart(t.label)), ...(more > 0 ? [`${String(more)} more`] : [])].join(", ")}`;
	};
	if (text === undefined) return false;
	const whole = left.map((_t, i) => named(i + 1));
	return (
		whole.includes(text) ||
		text === `${String(left.length)} not drawn` ||
		(text.endsWith("…") && named(1).startsWith(text.slice(0, -1)))
	);
}

/** The line that counts what a chart left out, and how many rows sit under it. */
function moreLine(scene: Scene) {
	const lines = of(scene, "more", "text");
	const [line] = lines;
	const stops = scene.hover?.stops ?? [];
	const under = line === undefined ? 0 : stops.filter((stop) => stop.y > line.y).length;
	return { count: lines.length, text: line?.text, under };
}

/**
 * Whether what a scene says it left out (`left`) is what it did not draw, row for row, and its
 * line names it.
 */
function listsLeft(scene: Scene, keys: readonly string[], text: string | undefined) {
	const listed = (scene.left ?? []).map((thing) => thing.key);
	const owed = notDrawn(
		keys,
		(scene.hover?.stops ?? []).map((stop) => stop.key),
	);
	return sameKeys(listed, owed) && namesLeft(text, scene.left ?? []);
}

/**
 * Whether a chart of rows says honestly what it left out. The rows drawn are among the rows
 * given, in their order; when some are left out and any is drawn, one line says exactly how
 * many, naming the first few, and stands where the rows were cut: under the rows drawn
 * that come before the first row left out, and over every row kept from further down (a row
 * in focus, a closing total). Otherwise there is no such line.
 */
export function countsTheRest(scene: Scene, keys: readonly string[]): boolean {
	const stops = scene.hover?.stops ?? [];
	const more = moreLine(scene);
	const left = keys.length - stops.length;
	const drawn = inOrder(
		stops.map((stop) => stop.key),
		keys,
	);
	// With nothing left out, or nothing drawn, there is no line; else exactly one, well placed.
	const none = left === 0 || stops.length === 0;
	const said = more.count === 1 && listsLeft(scene, keys, more.text);
	const placed = cutsOf(
		stops.map((stop) => stop.key),
		keys,
	).includes(stops.length - more.under);
	return drawn && (none ? more.count === 0 : said && placed);
}

/**
 * Where the rows drawn may have been cut: each count of rows drawn that follow the rows given
 * one for one from the first, the row after them left out, and the rest of the rows drawn
 * found in order further down. One count when every key is its own; rows that share a key may
 * be read more than one way, and each is an honest place for the line.
 */
function cutsOf(drawn: readonly string[], keys: readonly string[]): number[] {
	return Array.from({ length: drawn.length + 1 }, (_v, cut) => cut).filter(
		(cut) =>
			drawn.slice(0, cut).every((key, i) => key === keys[i]) &&
			inOrder(drawn.slice(cut), keys.slice(cut + 1)),
	);
}

/** A scene as rows for `countsTheRest`, its stops not one a row (a grid's cells): a stop a row, by key, at its height. */
export const asRows = (scene: Scene, rows: readonly { key: string; y: number }[]): Scene => ({
	...scene,
	hover: { snap: "y", stops: rows.map((row) => ({ ...row, x: 0, title: "", items: [] })) },
});

/**
 * Whether a chart of bars lying down writes its numbers in some rows and not in others: a
 * number beside every bar drawn, or beside none. A row left with no number would read as a row
 * with no value.
 */
export const numbersUneven = (scene: Scene) =>
	![0, of(scene, "bar", "rect").length].includes(of(scene, "value", "text").length);

/** A bar as drawn. */
type Bar = Extract<SceneNode, { kind: "rect" }>;

/** The bars of a part, each with the place in the data of the row it is on, and those on none. */
export type OnRows = { placed: { bar: Bar; index: number }[]; astray: string[] };

/**
 * Each bar of a part with the place in the data of the row it is on: the row of the stop whose
 * middle is the bar's middle. `rows` is the place in the data of each stop's row, top to bottom.
 * A bar whose middle is no row's, or whose key is not its row's key, is astray, named by its key.
 */
export function barsOnRows(scene: Scene, rows: readonly number[], part: Part = "bar"): OnRows {
	const stops = stopsOf(scene);
	const out: OnRows = { placed: [], astray: [] };
	for (const bar of of(scene, part, "rect")) {
		const at = stops.findIndex((s) => Math.abs(s.y - (bar.y + bar.height / 2)) < 1e-6);
		const index = rows[at];
		if (index === undefined || stops[at]?.key !== bar.key) out.astray.push(String(bar.key));
		else out.placed.push({ bar, index });
	}
	return out;
}

/**
 * Every row shown that is not the row owed there, by the shared rule (`shownRows`), and every bar
 * of some parts that is on no row shown or not under its row's key. `given` is the rows in the
 * order the chart draws them, each with its place in the data.
 */
export function rowsAstray(
	scene: Scene,
	given: readonly (Named & { at: number })[],
	parts: readonly Part[] = ["bar"],
): string[] {
	const shown = shownRows(given, scene);
	const places = shown.rows.map((row) => row.at);
	return [...shown.astray, ...parts.flatMap((part) => barsOnRows(scene, places, part).astray)];
}

/**
 * The least width a bar along a row is drawn at: a pixel, the library's rule for a bar lying
 * down, typed where the bar is drawn (`rowBar`). It is another rule than `MARK.least`, the
 * least of a column's height or a cell's side, so it is named here and not read from there.
 */
export const LEAST_BAR = 1;

/**
 * Every way some bars break "each bar's length is its datum's on one scale from zero", by
 * `offScale`: each bar paired with its datum by the key it carries, a bar at its least width
 * (one pixel) standing for a value no further from zero. `data` is every length owed, read from
 * the rows given: a valued row drawn with no bar is a failure, as is a bar with no datum.
 * `values` is every value the scale was made for, drawn or not, and `reads` the measure.
 */
export function lengthsOff(
	marks: readonly Placed[],
	data: readonly Datum[],
	scale: { values: readonly (number | null)[]; reads: Measure },
): string[] {
	const span = reach(scale.values, { reads: scale.reads });
	return offScale(marks, data, { zero: 0, least: LEAST_BAR, span });
}
