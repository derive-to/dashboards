import { type Percent, topAsWritten } from "../data/format";
import { pairKey } from "../data/rows";
import { addUp } from "../data/sum";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, noValue, shownOf, summary } from "../describe";
import type { HoverColumn, HoverItem, HoverStop } from "../scene/types";
import { type Part, type Parted, type TreemapRow, textOf } from "./treemap-data";
import type { Cell } from "./treemap-layout";
import { colorOf, type TreemapAt } from "./treemap-marks";

// What a treemap says: the summary for a reader who cannot see it, and what a pointer finds on a
// cell. The words it draws are the shared table's (`Words`). The summary speaks of every row,
// drawn or not: the largest part and its share, how few of the largest make up half the whole,
// what Other holds, and every row with no area, by why it has none.

/** The most parts Other's tooltip names one by one; the rest are counted, with their sum. */
const HELD = 8;

/** The most names a sentence of the summary lists one by one; the rest are counted. */
const LISTED = 4;

/** The columns a table of a treemap's stops has: each cell's value and its share. */
export const columnsOf = (measure: Measure, words: Pick<AllWords, "share">): HoverColumn[] => [
	{ key: "value", label: measure.label },
	{ key: "share", label: words.share },
];

/** The parts Other holds, the first few by name with their values, the rest counted with their sum. */
function heldItems(cell: Cell, at: TreemapAt): Omit<HoverItem, "color" | "x" | "y">[] {
	const { measure } = at;
	const named = cell.held.slice(0, HELD).map((part, i) => ({
		key: pairKey("held", String(i)),
		label: part.label,
		value: textOf(part, part.value, measure),
	}));
	const rest = cell.held.slice(HELD);
	if (rest.length === 0) return named;
	const sum = addUp(rest, (part) => part.value);
	return [
		...named,
		{ key: pairKey("held", "more"), label: at.words.more(rest.length), value: measure.text(sum) },
	];
}

/**
 * What a pointer finds on a cell: its name, its value and its share of the whole; on Other, the
 * parts it holds too. The cell is its band, lit whole.
 */
export function stopOf(cell: Cell, at: TreemapAt): HoverStop {
	const { box } = cell;
	const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const color = colorOf(cell, at);
	const items = [
		{ key: "value", label: at.measure.label, value: cell.text, bounds: box },
		{ key: "share", label: at.words.share, value: at.percent(cell.share) },
		...heldItems(cell, at),
	];
	return {
		key: cell.key,
		...centre,
		title: cell.label,
		band: box,
		items: items.map((item) => ({ ...item, color, ...centre })),
	};
}

/** What a treemap's words are written with: its measure and its percent writer. */
export type Wording = { measure: Measure; percent: Percent };

/**
 * What a treemap's summary speaks of: its rows, sorted by what can be drawn, the parts folded
 * into Other, and the parts left out as too small to find.
 */
export type Folded = Parted & { folded: readonly Part[]; small: readonly Part[] };

/** Some names in a list: the first few one by one, then how many more. */
function listed(names: readonly string[]): string {
	const more = names.length - LISTED;
	const first = names.slice(0, LISTED).join(", ");
	return more > 0 ? `${first} and ${String(more)} more` : first;
}

/** "Largest: Too expensive, 1,240, 31%": the largest part as written, of two or more. */
function largestOf(parts: readonly Part[], at: Wording): string | undefined {
	const top = topAsWritten(parts, (part) => part.value, at.measure.text);
	if (top === undefined) return undefined;
	return `Largest: ${top.label}, ${textOf(top, top.value, at.measure)}, ${at.percent(top.share)}`;
}

/**
 * "Largest 3 together: 72%": how few of the largest parts make up half the whole or more, said
 * of four parts or more when it takes two or more of them (one alone is said as the largest).
 */
function halfOf(parts: readonly Part[], at: Wording): string | undefined {
	if (parts.length < 4) return undefined;
	let sum = 0;
	const count = parts.findIndex((part) => {
		sum += part.share;
		return sum >= 0.5;
	});
	if (count < 1) return undefined;
	return `Largest ${String(count + 1)} together: ${at.percent(sum)}`;
}

/**
 * "Other: 16 parts, 1,240, 3.1%: Billing, Setup, Docs, Speed and 12 more": some parts with no
 * cell of their own, after the words for why (`opening`): how many, their sum, its share, and
 * their names. Nothing for none.
 */
function withoutCells(opening: string, parts: readonly Part[], at: Wording): string | undefined {
	if (parts.length === 0) return undefined;
	const value = addUp(parts, (part) => part.value);
	const share = addUp(parts, (part) => part.share);
	const names = listed(parts.map((part) => part.label));
	return `${opening}: ${counted(parts.length, "part")}, ${at.measure.text(value)}, ${at.percent(share)}: ${names}`;
}

/** "Below zero, not drawn: Refunds −$40": a value below zero has no area, so is named with its value. */
function belowOf(rows: readonly TreemapRow[], measure: Measure): string | undefined {
	const named = rows.flatMap((row) =>
		row.value === null ? [] : [`${row.label} ${textOf(row, row.value, measure)}`],
	);
	return named.length === 0 ? undefined : `Below zero, not drawn: ${listed(named)}`;
}

/**
 * The treemap in words: how many parts and how many have a cell of their own, the largest, how
 * few make up half, what Other holds, the parts too small to draw, and the rows with no area:
 * below zero, at zero, and with no value.
 */
export function describeTreemap(data: Folded, at: Wording & { shown: number }): string {
	const { parts, zero } = data;
	return summary(
		[`Treemap of ${at.measure.label}`, shownOf(data.rows.length, at.shown, "part")],
		[
			largestOf(parts, at),
			halfOf(parts, at),
			withoutCells("Other", data.folded, at),
			withoutCells("Too small to draw", data.small, at),
			belowOf(data.below, at.measure),
			zero.length === 0 ? undefined : `At zero, no area: ${listed(zero.map((row) => row.label))}`,
			noValue(data.none.length, "part"),
		],
	);
}
