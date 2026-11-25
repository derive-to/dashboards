import { ENGLISH, keyOf, type Scene } from "../src/index";
import { countsTheRest } from "./row-bars";
import { of, stopsOf } from "./scene";
import { chartOf, type Given, standing, valueAt } from "./stack-cases";
import {
	drawnRows,
	groupedOff,
	owedColumns,
	rowsOwed,
	sharesWritten,
	shortShares,
	stackedOff,
} from "./stack-reads";

// The checks a stack's laws make, each a list of what is wrong with one chart (empty for a
// sound one), so a law's body only draws and compares. Each holds the chart to what its data
// owes: a check of one way of standing owes nothing of a chart that stands another way.

/** Every stacked segment off its value, when the bars stack. */
export const stackedWrong = (given: Given) =>
	standing(given) === "stacked" ? stackedOff(chartOf(given), given, false) : [];

/** Every bar of shares short of the whole width, and every segment off its share, when the bars are shares. */
export function sharesWrong(given: Given): string[] {
	if (standing(given) !== "share") return [];
	const scene = chartOf(given);
	return [...shortShares(scene, given), ...stackedOff(scene, given, true)];
}

/** Every bar side by side off its value from zero, when the parts stand side by side. */
export const groupedWrong = (given: Given) =>
	standing(given) === "grouped" ? groupedOff(chartOf(given), given) : [];

/** Whether a part is Other, as a host says it. */
const otherGiven = (part: { label: string; other?: boolean }) =>
	part.other === true || part.label.trim().toLowerCase() === "other";

/** How large a part is over all rows, as owed: its values above zero added up, or the size of each where values do not add up. */
const sizeOf = (given: Given, part: number) =>
	given.data.rows.reduce((sum, _r, i) => {
		const v = valueAt(given, i, part) ?? 0;
		return sum + (given.measure.additive === false ? Math.abs(v) : Math.max(0, v));
	}, 0);

/** A part folded or left out that is larger than one drawn apart, and more than six drawn apart. */
export function foldedWrong(given: Given): string[] {
	const scene = chartOf(given);
	const left = new Set((scene.left ?? []).map((l) => l.key));
	const own = given.data.parts
		.map((part, p) => ({ part, p }))
		.filter(({ part }) => !otherGiven(part));
	const out = own.filter(({ part }) => left.has(keyOf(part))).map(({ p }) => sizeOf(given, p));
	const kept = own.filter(({ part }) => !left.has(keyOf(part))).map(({ p }) => sizeOf(given, p));
	const largest = Math.max(0, ...out);
	const least = Math.min(Number.POSITIVE_INFINITY, ...kept);
	return [
		...(largest <= least ? [] : [`folded ${String(largest)} over drawn ${String(least)}`]),
		...(kept.length <= 6 ? [] : [`${String(kept.length)} parts drawn apart`]),
	];
}

/** The words of a line that is not the line counting the rows left out: the values with no mark, or why nothing is drawn. */
const NOT_ROWS =
	/^(?:No value|Below zero|Zero:|No rows$|Every value is missing$|No value above zero$|Too small to draw$)/u;

/**
 * The scene as a chart of rows alone: without the lines that are not the line counting the rows
 * left out (the legend's count of the parts it has no room to name, the line naming the values
 * that have no mark, "Not drawn: …", and the line that says why nothing is drawn), and with
 * only rows in what it left out.
 */
const rowsAlone = (scene: Scene, given: Given): Scene => {
	const counted = countOfUnseen(scene, given);
	return {
		...scene,
		// What it left out, rows alone: the parts it folded or left out are a law of their own.
		left: (scene.left ?? []).filter((l) => !given.data.parts.some((p) => keyOf(p) === l.key)),
		nodes: scene.nodes.filter(
			(n) =>
				!(
					n.part === "more" &&
					n.kind === "text" &&
					(n.y < scene.plot.y || NOT_ROWS.test(n.full ?? n.text) || n === counted)
				),
		),
	};
};

/**
 * The line naming the values with no mark when, with no room for one name a reason, it says one
 * count ("13 not drawn"): the lowest line under the legend, under the rows' own when the rows'
 * is drawn too, or alone when no row is left out. None when the lowest line is no such count.
 */
function countOfUnseen(scene: Scene, given: Given) {
	const lines = of(scene, "more", "text")
		.filter((line) => line.y > scene.plot.y)
		.toSorted((a, b) => b.y - a.y);
	const [lowest] = lines;
	const rows = new Set(given.data.rows.map((row) => keyOf(row)));
	const rowsLeft = (scene.left ?? []).some((left) => rows.has(left.key));
	const count = lowest !== undefined && /^\d+ not drawn$/u.test(lowest.text);
	return count && (lines.length > 1 || !rowsLeft) ? lowest : undefined;
}

/** The rows drawn out of the order owed, and a line counting the rest that is wrong or missing. */
export function rowsWrong(given: Given): string[] {
	const scene = chartOf(given);
	const owed = rowsOwed(scene, given);
	const drawn = stopsOf(scene).map((s) => s.key);
	const order = drawn.every((key, i) => key === owed[i])
		? []
		: [`drew ${drawn.join()} for ${owed.join()}`];
	return [
		...order,
		...(countsTheRest(rowsAlone(scene, given), owed) ? [] : ["the rest are not counted"]),
	];
}

/** Whether a row drawn has every value given, none below zero: its total is known. */
const known = (given: Given, row: number) =>
	given.data.parts.every((_p, j) => {
		const v = valueAt(given, row, j);
		return v !== null && v >= 0;
	});

/** Totals written beside some rows with a known total and not others, or beside a row with none. */
export function totalsWrong(given: Given): string[] {
	if (standing(given) !== "stacked") return [];
	const scene = chartOf(given);
	const numbers = of(scene, "value", "text").map((t) => t.y);
	const rows = drawnRows(scene, given)
		.filter((row) => known(given, row.i))
		.map((row) => row.key);
	const keys = new Set(rows);
	const ys = stopsOf(scene)
		.filter((s) => keys.has(s.key))
		.map((s) => s.y);
	const even = numbers.length === 0 || numbers.length === ys.length;
	const placed = numbers.every((y) => ys.includes(y));
	return even && placed
		? []
		: [`${String(numbers.length)} totals for ${String(ys.length)} rows with one`];
}

/**
 * A pointer's item that is no part drawn, or bounded by a box no segment of it fills; or, of a
 * part left out past the palette, one bounded by any box, or not said to be not shown.
 */
export function itemsWrong(given: Given): string[] {
	const scene = chartOf(given);
	const columns = new Set(owedColumns(scene, given).map((c) => c.key));
	const past = new Set(
		given.data.parts.map((part) => keyOf(part)).filter((key) => !columns.has(key)),
	);
	const bars = of(scene, "bar", "rect");
	return stopsOf(scene).flatMap((stop) =>
		stop.items.flatMap((item) => {
			const box = item.bounds;
			const filled =
				box === undefined ||
				bars.some((b) => b.x === box.x && b.y === box.y && b.width === box.width);
			const told = past.has(item.key) && box === undefined && item.aside === ENGLISH.unshown;
			return (columns.has(item.key) && filled) || told ? [] : [`${stop.key} ${item.key}`];
		}),
	);
}

/**
 * Names as a summary lists them: the first four, then how many more; parted by semicolons when
 * one holds a comma.
 */
function firstFour(names: readonly string[]): string {
	const named = names.slice(0, 4);
	const more = names.length > 4 ? [`and ${String(names.length - 4)} more`] : [];
	return [...named, ...more].join(named.some((name) => name.includes(",")) ? "; " : ", ");
}

/**
 * The sentence a summary owes of the values given that are missing, for a measure that adds up:
 * each by row and part, the rows in the order owed and each row's parts in the order given, the
 * first four by name and the rest counted, said to be left out of the shares when some value is
 * above zero in a part drawn (Other's being its parts added up, which may come to nothing). Nothing when none is missing.
 */
export function missingOwed(given: Given): string | undefined {
	const missing = cellsOwed(given, (value) => value === null);
	if (missing.length === 0) return undefined;
	const shared = sharesWritten(chartOf(given), given);
	return ended(`${shared ? "No value, not in the shares" : "No value"}: ${firstFour(missing)}`);
}

/** A sentence as a summary ends it: one that already ends in a full stop (a part named ".") takes no second one. */
const ended = (said: string) => (said.endsWith(".") ? said : `${said}.`);

/** The values given that pass a test, each by row and part, the rows in the order owed and each row's parts in the order given. */
function cellsOwed(given: Given, test: (value: number | null) => boolean): string[] {
	const order = rowsOwed(chartOf(given), given);
	const rows = given.data.rows.map((row, i) => ({ row, i }));
	return order.flatMap((key) =>
		rows
			.filter(({ row }) => keyOf(row) === key)
			.flatMap(({ row, i }) =>
				given.data.parts.flatMap((part, j) =>
					test(valueAt(given, i, j)) ? [`${row.label} · ${part.label}`] : [],
				),
			),
	);
}

/**
 * The sentence a summary owes of the values of zero, which have no length: each by row and part,
 * in the order the missing are owed, the first four by name and the rest counted. A zero is in
 * the shares, at none of them, so it is never said to be left out of them. Nothing when none is zero.
 */
export function zeroOwed(given: Given): string | undefined {
	const zero = cellsOwed(given, (value) => value === 0);
	return zero.length === 0 ? undefined : ended(`Zero: ${firstFour(zero)}`);
}

/** The names a line sets apart in isolates, after the words that open its group. */
function namedUnder(line: string, head: string): { named: string[]; more: number } {
	const group = line.split(/\. (?=[A-Z])/u).find((sentence) => sentence.startsWith(`${head}: `));
	if (group === undefined) return { named: [], more: 0 };
	const named = [...group.matchAll(/⁨(?<name>[^⁨⁩]*)⁩/gu)].map((m) => m.groups?.name ?? "");
	const more = Number(/(?<count>\d+) more$/u.exec(group)?.groups?.count ?? 0);
	return { named, more };
}

/** The parts a scene leaves out that are no row: in a stack of a rate, those past the palette. */
function pastOf(scene: Scene, given: Given) {
	const rows = new Set(given.data.rows.map((row) => keyOf(row)));
	return (scene.left ?? []).filter((left) => !rows.has(left.key));
}

/**
 * Whether the line under the rows names each part left out under "Not shown", or counts it
 * there: a group of the line naming what is not drawn (on one of its two lines, when it takes
 * two), apart from the rows' own "Not shown" line, which names rows; or, where not one name a
 * reason fits, that line's one count of all it does not draw, these parts among them.
 */
function lineOwes(scene: Scene, past: readonly { label: string }[]): string[] {
	const lines = of(scene, "more", "text").map((text) => text.text);
	const count = lines.flatMap((text) => /^(?<all>\d+) not drawn$/u.exec(text)?.groups?.all ?? []);
	if (count.some((all) => Number(all) >= past.length)) return [];
	const said = lines
		.map((text) => namedUnder(text, "Not shown"))
		.find((one) => one.named.length > 0 && one.named.every((name) => /^P\d+$/u.test(name)));
	const named = said?.named ?? [];
	const each = named.every((name) => past.some((part) => part.label === name));
	return each && named.length + (said?.more ?? 0) === past.length
		? []
		: [`line names ${named.join()} of ${past.map((part) => part.label).join()}`];
}

/** Whether each row's item for a part left out says its value is not shown, where it has one. */
function itemsOwe(scene: Scene, given: Given, past: readonly { key: string; label: string }[]) {
	return stopsOf(scene).flatMap((stop) =>
		past.flatMap((part) => {
			const r = given.data.rows.findIndex((row) => keyOf(row) === stop.key);
			const p = given.data.parts.findIndex((one) => keyOf(one) === part.key);
			const item = stop.items.find((one) => one.key === part.key);
			const ok =
				valueAt(given, r, p) === null ? item === undefined : item?.aside === ENGLISH.unshown;
			return ok ? [] : [`${stop.key} ${part.label}: ${String(item?.aside)}`];
		}),
	);
}

/**
 * What a stack of a measure that does not add up owes of the parts it leaves out past the
 * palette, when it draws rows: the line under its rows names each under "Not shown" or counts
 * it there, and its reader's table has a column for each, every row with a value for it saying
 * that value and that it is not shown. The parts left out are those `scene.left` lists.
 */
export function pastUnnamed(given: Given): string[] {
	const scene = chartOf(given);
	if (stopsOf(scene).length === 0) return [];
	const past = pastOf(scene, given);
	const columns = new Set((scene.hover?.columns ?? []).map((column) => column.key));
	return [
		...lineOwes(scene, past),
		...past.flatMap((part) => (columns.has(part.key) ? [] : [`no column ${part.label}`])),
		...itemsOwe(scene, given, past),
	];
}

/**
 * What every share a stack writes is of, from its data: those above zero when a value is below
 * zero, else those with a value when one is missing, else all. A pointer says so beside each
 * share, and the summary of the largest part's.
 */
function sharesOwed(given: Given): "all" | "those with a value" | "those above zero" {
	const values = given.data.rows.flatMap((_row, r) =>
		given.data.parts.map((_part, p) => valueAt(given, r, p)),
	);
	if (values.some((value) => value !== null && value < 0)) return "those above zero";
	return values.includes(null) ? "those with a value" : "all";
}

/** What a stack's summary says its largest part's share is of; none when it names no largest part. */
const largestOf = (summary: string) =>
	/Largest part: [\s\S]*? of (all|those with a value|those above zero)(?:\.|$)/u.exec(summary)?.[1];

/** The summary's largest part's share said to be of what its shares are not of. */
export function largestShareWrong(given: Given): string[] {
	const said = largestOf(chartOf(given).summary);
	const owed = sharesOwed(given);
	return said === undefined || said === owed ? [] : [`said of ${said}, owed of ${owed}`];
}
