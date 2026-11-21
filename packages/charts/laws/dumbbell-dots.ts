import {
	type DumbbellRow,
	keyOf,
	type Measure,
	type Points,
	pairKey,
	type Scene,
	type Value,
} from "../src/index";
import { settled } from "./arbitraries";
import { reach } from "./drawn";
import { shownRows } from "./row-bars";
import { of, stopsOf } from "./scene";
import { offScale } from "./scene-data";
import { arrowFor, paintFor, palette, signIn, wayAsWritten, worthFor } from "./scene-reads";
import { ticksAlong } from "./scene-ticks";

// What the laws of a dumbbell read off a scene, worked out from the scene and the rows alone:
// its dots, each paired with the value it stands for; the way each row went, from its two
// values (by the library's one rule, `wayAsWritten`), and the arrow, colour and points that way
// owes; and the rows that lack an end.

/**
 * The dots not at their values' places on one scale for all rows: each row's dot then and dot
 * now must lie on it. A dot is paired with its value by the key it carries and its end; the
 * rows drawn are `shownRows` of `given`, in the order given, and a row drawn where another is
 * owed is a failure. The scale is made for every row
 * given, drawn or not, in the measure that `reads` it: values far closer than that reach may
 * share a place. Each number written on the axis under the rows sits where that scale puts it.
 */
export function offTheScale(
	scene: Scene,
	given: readonly DumbbellRow<Value>[],
	reads: Measure,
): string[] {
	const ends = ["from", "to"] as const;
	const shown = shownRows(given, scene);
	const data = shown.rows.flatMap((row) =>
		ends.flatMap((end) => {
			const value = settled(row[end]);
			return value === null ? [] : [{ key: pairKey(keyOf(row), end), value }];
		}),
	);
	// A dot with no key is left without one, so `offScale` counts it a failure.
	const marks = ends.flatMap((end) =>
		of(scene, end, "circle").map((dot) => ({
			key: dot.key === undefined ? undefined : pairKey(dot.key, end),
			at: dot.cx,
		})),
	);
	const span = reach(
		given.flatMap((row) => [row.from, row.to]),
		{ zero: false, reads },
	);
	// The numbers under the rows, as places right of the picture's left edge, as a dot's are.
	const axis = { ticks: ticksAlong(scene, 0), reads };
	return [...shown.astray, ...offScale(marks, data, { span, axis })];
}

/**
 * What a dumbbell's rows are read by: its measure (how it writes a value, whether a value is a
 * share, which way is better), how it writes points when it does, and its own palette place.
 */
export type Read = {
	measure: Pick<Measure, "better" | "share" | "text">;
	points?: Points | undefined;
	slot: number;
};

/**
 * Which way a row went, worked out from its two values given, apart from the chart, by the
 * library's one rule (`wayAsWritten`): none when an end is missing.
 */
function wayOf(row: DumbbellRow<Value>, read: Read): number {
	const from = settled(row.from);
	const to = settled(row.to);
	return from === null || to === null ? 0 : wayAsWritten(from, to, read.measure, read.points);
}

/** The numbers written in the row at a height. */
const valuesAt = (scene: Scene, y: number) =>
	of(scene, "value", "text").flatMap((t) => (Math.abs(t.y - y) < 1 ? [t.text] : []));

/** The colours a row's marks at a height wear: its link's, its dot now's fill, its dot then's ring. */
const paintsAt = (scene: Scene, y: number) => [
	...of(scene, "link", "line").flatMap((l) => (Math.abs(l.y1 - y) < 1e-6 ? [l.stroke] : [])),
	...of(scene, "to", "circle").flatMap((d) => (Math.abs(d.cy - y) < 1e-6 ? [d.fill] : [])),
	...of(scene, "from", "circle").flatMap((d) => (Math.abs(d.cy - y) < 1e-6 ? [d.stroke] : [])),
];

/**
 * What one row drawn owes, from its data alone: the number now with the arrow of the way it
 * went before it ("↑ 88%"), and the colour it must wear: with no better way the chart's own;
 * good or bad by the way it went and the better way where that number is written with its
 * arrow; grey where it went no way or its number has no room.
 */
function owedOf(row: DumbbellRow<Value>, written: readonly string[], read: Read) {
	const way = wayOf(row, read);
	const to = settled(row.to);
	const bare = to === null ? undefined : read.measure.text(to);
	const now = way === 0 ? bare : `${arrowFor(way)} ${bare ?? ""}`;
	const shown = way !== 0 && written.includes(now ?? "");
	const paint = paintFor(shown ? way : 0, read.measure.better, palette(read.slot));
	return { way, now, bare, paint };
}

/**
 * Each row drawn (the rows of `given` in the order given, as `shownRows` pairs them) whose words
 * or colours say a way other than its data went: an arrow on any number but the number now with
 * the arrow its data owes, a number now that moved written with no arrow, or a mark (link or
 * dot) in a colour other than its data owes. The way is worked out from the rows given, never
 * read back from the chart's own words.
 */
export function dishonest(
	scene: Scene,
	given: readonly DumbbellRow<Value>[],
	read: Read,
): string[] {
	const shown = shownRows(given, scene);
	const stops = stopsOf(scene);
	const wrong = shown.rows.flatMap((row, i) => {
		const y = stops[i]?.y ?? Number.NaN;
		const written = valuesAt(scene, y);
		const owed = owedOf(row, written, read);
		const from = settled(row.from);
		// The number then may read as the number now; past it, a bare number now is unarrowed.
		const then = from !== null && read.measure.text(from) === owed.bare ? 1 : 0;
		const unarrowed = owed.way !== 0 && written.filter((t) => t === owed.bare).length > then;
		const misarrowed = written.some((t) => /[↑↓]/u.test(t) && t !== owed.now);
		const miscoloured = paintsAt(scene, y).some((p) => p !== owed.paint);
		return unarrowed || misarrowed || miscoloured ? [keyOf(row)] : [];
	});
	return [...shown.astray, ...wrong];
}

/**
 * Whether a row owes its change in points beside its value now: a share whose chart is given a
 * points writer, in a row with both ends. Every other row owes none.
 */
const owesPoints = (row: DumbbellRow<Value>, read: Read) =>
	read.measure.share === true &&
	read.points !== undefined &&
	settled(row.from) !== null &&
	settled(row.to) !== null;

/**
 * The changes in points written wrong (rows of `given` in the order given, by key): one owed and
 * not written beside the value now in the tooltip, one written where none is owed, one with
 * more than one sign (or the hyphen for a minus), or one signed other than the way its row's
 * data went ("+" up, "−" down, none for no way), worked out from the rows given.
 */
export function missigned(
	scene: Scene,
	given: readonly DumbbellRow<Value>[],
	read: Read,
): string[] {
	const shown = shownRows(given, scene);
	return stopsOf(scene).flatMap((stop, i) => {
		const aside = stop.items.find((item) => item.key === "to")?.aside;
		const row = shown.rows[i];
		if (row === undefined) return [stop.key];
		if (aside === undefined) return owesPoints(row, read) ? [keyOf(row)] : [];
		const doubled = !/^[+−]?[^+−-]+$/u.test(aside);
		const wrong = !owesPoints(row, read) || doubled || signIn(aside) !== wayOf(row, read);
		return wrong ? [`${keyOf(row)}: ${aside}`] : [];
	});
}

/**
 * The row a dumbbell owes as having moved most, worked out from the rows given: of two rows or
 * more with both ends (Other aside), the one whose two values are furthest apart among those
 * that went a way (`wayOf`); none when the two furthest read alike, or none of them moved.
 */
function movedMostOwed(
	given: readonly DumbbellRow<Value>[],
	read: Read,
): DumbbellRow<Value> | undefined {
	const whole = given.flatMap((row) => {
		const [from, to] = [settled(row.from), settled(row.to)];
		return row.other === true || from === null || to === null
			? []
			: [{ row, size: Math.abs(to - from) }];
	});
	const [first, second] = whole
		.filter(({ row }) => wayOf(row, read) !== 0)
		.toSorted((a, b) => b.size - a.size);
	if (whole.length < 2 || first === undefined) return undefined;
	const { text } = read.measure;
	return second !== undefined && text(second.size) === text(first.size) ? undefined : first.row;
}

/**
 * Every way a summary names the row that moved most other than its data owes: a row named
 * where none is owed; the one owed not named once, with its two values; or said better or
 * worse other than its way and the measure owe (rule 56), right after its two values and its
 * change in points.
 */
export function movedMostOff(
	summary: string,
	given: readonly DumbbellRow<Value>[],
	read: Read,
): string[] {
	const owed = movedMostOwed(given, read);
	const count = summary.split("Moved most: ").length - 1;
	if (owed === undefined) return count === 0 ? [] : [summary];
	const { text } = read.measure;
	const ends = `${text(settled(owed.from) ?? 0)} to ${text(settled(owed.to) ?? 0)}`;
	const said = `Moved most: ${owed.label}, ${ends}`;
	const at = summary.indexOf(said);
	if (count !== 1 || at === -1) return [`${summary} (owed: ${said})`];
	const after = summary.slice(at + said.length).replace(/^ \([^)]*\)/u, "");
	const worth = worthFor(wayOf(owed, read), read.measure.better);
	return after.startsWith(`${worth}.`) ? [] : [`${summary} (owed: ${said}${worth})`];
}

/** How many rows given have no value at either end, and how many lack one end: what the summary counts. */
export const endsMissing = (rows: readonly DumbbellRow<Value>[]) => ({
	both: rows.filter((r) => settled(r.from) === null && settled(r.to) === null).length,
	one: rows.filter((r) => (settled(r.from) === null) !== (settled(r.to) === null)).length,
});

/** What a row is ranked by: its value now, or its change from then to now; nothing when it has none. */
function sizeOf(row: DumbbellRow<Value>, sort: "value" | "change"): number | null {
	const [from, to] = [settled(row.from), settled(row.to)];
	if (sort === "value") return to;
	return from === null || to === null ? null : to - from;
}

/**
 * The rows in the order a dumbbell owes them, worked out apart from the chart: as given; or by
 * the value now, or by the change from then to now, largest first, a row with none after those
 * that have one. Other is last whatever the order, and rows alike keep the order they came in.
 */
export function asOrdered(
	rows: readonly DumbbellRow<Value>[],
	sort: "value" | "change" | "given",
): DumbbellRow<Value>[] {
	const group = (row: DumbbellRow<Value>) => {
		if (row.other === true) return 2;
		return sort !== "given" && sizeOf(row, sort) === null ? 1 : 0;
	};
	const size = (row: DumbbellRow<Value>) => (sort === "given" ? 0 : (sizeOf(row, sort) ?? 0));
	return rows
		.map((row, at) => ({ row, at }))
		.toSorted((a, b) => group(a.row) - group(b.row) || size(b.row) - size(a.row) || a.at - b.at)
		.map(({ row }) => row);
}
