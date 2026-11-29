import {
	type DumbbellRow,
	keyOf,
	type Measure,
	MUTED,
	OTHER,
	type Scene,
	SURFACE,
	type Value,
} from "../src/index";
import { settled } from "./arbitraries";
import { of } from "./scene";
import { palette } from "./scene-paints";

// What the laws of a slope chart read off a scene, and what they owe from the rows given, each
// worked out apart from the other: the rows drawn on a side, top to bottom, with the words in
// each; and the order, the places, the moves and the colours the data owes, by rules stated here
// and never read back from the chart.

/** A side of a slope chart: the order then (`from`), on the left, or the order now (`to`). */
export type End = "from" | "to";

/** A row as it is drawn on one side: its dot, and the words written in its row there. */
export type Seen = {
	key: string;
	y: number;
	/** Whether its dot is hollow: the surface inside a stroke of its colour. */
	hollow: boolean;
	/** The colour its dot wears. */
	paint: string;
	place: string | undefined;
	name: string | undefined;
	value: string | undefined;
	/** The places moved, in ink, and the value's own change, in grey: on the right only. */
	moved: string | undefined;
	change: string | undefined;
};

/** Where a side's dots stand across, when it has any. */
const dotsAt = (scene: Scene, end: End) => of(scene, end, "circle")[0]?.cx;

/** Whether a text at `x` is in a side's columns: outside the stretch the lines cross. */
function onSide(scene: Scene, end: End, x: number): boolean {
	const at = dotsAt(scene, end);
	if (at === undefined) return false;
	return end === "from" ? x < at : x > at;
}

/** The texts of a part in a side's columns at a height, left to right. */
const wordsAt = (scene: Scene, part: "tick" | "name" | "value" | "change", at: [End, number]) =>
	of(scene, part, "text")
		.filter((text) => onSide(scene, at[0], text.x) && Math.abs(text.y - at[1]) < 0.5)
		.toSorted((a, b) => a.x - b.x);

/** The rows drawn on a side, top to bottom: a dot each, and the words in its row. */
export function seenOn(scene: Scene, end: End): Seen[] {
	return of(scene, end, "circle")
		.toSorted((a, b) => a.cy - b.cy)
		.map((dot) => {
			const hollow = dot.stroke !== undefined && dot.stroke !== SURFACE;
			const changes = wordsAt(scene, "change", [end, dot.cy]);
			return {
				key: dot.key ?? "",
				y: dot.cy,
				hollow,
				paint: (hollow ? dot.stroke : dot.fill) ?? "",
				place: wordsAt(scene, "tick", [end, dot.cy])[0]?.text,
				name: wordsAt(scene, "name", [end, dot.cy])[0]?.text,
				value: wordsAt(scene, "value", [end, dot.cy])[0]?.text,
				moved: changes.find((text) => text.fill !== MUTED)?.text,
				change: changes.find((text) => text.fill === MUTED)?.text,
			};
		});
}

/** The words written between the two columns of dots, where a line would run: "not in Q2". */
export function between(scene: Scene): { key: string | undefined; text: string; y: number }[] {
	const left = dotsAt(scene, "from") ?? Number.NEGATIVE_INFINITY;
	const right = dotsAt(scene, "to") ?? Number.POSITIVE_INFINITY;
	return of(scene, "change", "text")
		.filter((text) => text.x > left && text.x < right)
		.map((text) => ({ key: text.key, text: text.text, y: text.y }));
}

/** A row on one side as the data owes it: its value there and its place, none for Other. */
export type Owed = {
	row: DumbbellRow<Value>;
	key: string;
	value: number;
	place: number | undefined;
};

/**
 * A side's rows in the order the data owes, each with its place: a row's place is one more than
 * the rows ahead of it that read another number (the larger ahead, or the smaller when the
 * measure says down is better), so rows that read alike share a place and the next takes the
 * place after them all. Rows of one place keep the order given. Other has no place and is last.
 */
export function owedOn(
	rows: readonly DumbbellRow<Value>[],
	end: End,
	reads: Pick<Measure, "text" | "better">,
): Owed[] {
	const valued = rows.flatMap((row, at) => {
		const value = settled(row[end]);
		return value === null ? [] : [{ row, key: keyOf(row), value, at }];
	});
	const ranked = valued.filter((one) => one.row.other !== true);
	const ahead = (a: number, b: number) => (reads.better === "down" ? a < b : a > b);
	const placed = ranked.map((one) => ({
		...one,
		place:
			1 +
			ranked.filter(
				(other) =>
					ahead(other.value, one.value) && reads.text(other.value) !== reads.text(one.value),
			).length,
	}));
	return [
		...placed.toSorted((a, b) => a.place - b.place || a.at - b.at),
		...valued.filter((one) => one.row.other === true).map((one) => ({ ...one, place: undefined })),
	].map(({ row, key, value, place }) => ({ row, key, value, place }));
}

/** A row's place on each side as the data owes it, by the row itself: none where it has no value or is Other. */
export function placesOwed(
	rows: readonly DumbbellRow<Value>[],
	reads: Pick<Measure, "text" | "better">,
): Map<DumbbellRow<Value>, { from: number | undefined; to: number | undefined }> {
	const from = new Map(owedOn(rows, "from", reads).map((one) => [one.row, one.place]));
	const to = new Map(owedOn(rows, "to", reads).map((one) => [one.row, one.place]));
	return new Map(rows.map((row) => [row, { from: from.get(row), to: to.get(row) }]));
}

/** How many places a row moved up the order, below zero for down: none unless it has a place on both sides. */
export function movedOwed(places: {
	from: number | undefined;
	to: number | undefined;
}): number | undefined {
	return places.from === undefined || places.to === undefined ? undefined : places.from - places.to;
}

/** The places moved as the chart owes them written: an arrow up or down the order and how many, or 0. */
export function movedText(moved: number): string {
	if (moved === 0) return "0";
	return `${moved > 0 ? "↑" : "↓"} ${String(Math.abs(moved))}`;
}

/** How many places a text says a row moved up the order, below zero for down: not a number for any other text. */
export function movedIn(text: string): number {
	if (text === "0") return 0;
	const found = /^(?<way>[↑↓]) (?<count>\d+)$/u.exec(text);
	if (found?.groups === undefined) return Number.NaN;
	return (found.groups.way === "↑" ? 1 : -1) * Number(found.groups.count);
}

/**
 * The colour a row owes: Other's grey for Other and for a row out of focus; the chart's own for a
 * row whose place changed; grey for one that kept its place or has only one.
 */
export function paintOwed(
	row: DumbbellRow<Value>,
	at: {
		places: { from: number | undefined; to: number | undefined };
		focus: readonly string[] | undefined;
		slot: number;
	},
): string {
	if (row.other === true) return OTHER;
	if (at.focus !== undefined && !at.focus.includes(keyOf(row))) return OTHER;
	const moved = movedOwed(at.places);
	return moved === undefined || moved === 0 ? MUTED : palette(at.slot);
}

/** The rows given that have a value on both sides and are not Other: the ones with an order to compare. */
export const wholeRows = (rows: readonly DumbbellRow<Value>[]) =>
	rows.filter(
		(row) => row.other !== true && settled(row.from) !== null && settled(row.to) !== null,
	);
