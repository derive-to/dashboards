import { exactText, readingOf } from "../data/digits";
import { type Percent, topAsWritten } from "../data/format";
import { type Kept, once } from "../data/remember";
import { keyOf, pairKey } from "../data/rows";
import { shareLabel } from "../data/shares";
import { addUp } from "../data/sum";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, firstFew, shownOf, summary, whySaid } from "../describe";
import type { HoverColumn, HoverItem, HoverStop, UnseenRow } from "../scene/types";
import { type Part, type Parted, type TreemapRow, textOf, treemapShares } from "./treemap-data";
import type { Cell } from "./treemap-layout";
import { colorOf, type TreemapAt } from "./treemap-marks";

// What a treemap says: the summary for a reader who cannot see it, what a pointer finds on a
// cell, and the table a screen reader reads, whose rows are the cells and then the rows with no
// cell, each with why. The words it draws are the shared table's (`Words`). The summary speaks of
// every row, drawn or not: the largest part and its share (with no one largest, the parts
// themselves), how few of the largest make up half the whole, what Other holds, and every row
// with no area, by why it has none. A share is of the parts with a value: with a row that has
// none, the summary and the table say so.

/** The most parts Other's tooltip names one by one; the rest are counted, with their sum. */
const HELD = 8;

/** The columns a table of a treemap's stops has: each cell's value and its share, under its name. */
export const columnsOf = (measure: Measure, share: string): HoverColumn[] => [
	{ key: "value", label: measure.label },
	{ key: "share", label: share },
];

/**
 * What a share is called in a tooltip and the table: of the total, or, with a row that has no
 * value or one below zero, of the parts with one or above zero.
 */
export const shareLabelOf = (data: Parted, words: AllWords) =>
	shareLabel(treemapShares(data), words);

/** Why a row has no cell, where its share would be, by why: its value is written beside it, but for one with none. */
type Why = { row: TreemapRow; value: string | undefined; why: string };

/** Each row's value as written, by its measure (`once`). */
const WRITTEN: Kept<TreemapRow, string> = new WeakMap();

/**
 * The rows with no cell as rows of the table, after the cells: those with no area in the order
 * given, then the parts too small to draw in the order they are laid. Each with its value where
 * it has one, and why it has no cell where its share would be. A row with no value is left out
 * of the shares the cells write; a row of zero has a share of none.
 */
export function unseenRows(
	data: Parted,
	at: { small: readonly Part[]; measure: Measure; percent: Percent; words: AllWords },
): UnseenRow[] {
	const why = (row: TreemapRow): Why[] => {
		const given = row.value;
		if (given === null) return [{ row, value: undefined, why: at.words.unshared }];
		if (given > 0) return [];
		// Only a row with no cell has its value written here, once a row and measure: a chart of
		// thousands too small to draw writes them once, not again at every new size.
		const value = once(WRITTEN, row, [at.measure], () => textOf(row, given, at.measure));
		if (given < 0) return [{ row, value, why: at.words.belowZero }];
		return [{ row, value, why: at.percent(0) }];
	};
	const small = at.small.map((row): Why => {
		const value = once(WRITTEN, row, [at.measure], () => textOf(row, row.value, at.measure));
		return { row, value, why: at.words.tooSmall };
	});
	return [...data.rows.flatMap((row) => why(row)), ...small].map((one) => ({
		key: keyOf(one.row),
		title: one.row.label,
		items: [
			...(one.value === undefined ? [] : [{ key: "value", value: one.value }]),
			{ key: "share", value: one.why },
		],
	}));
}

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
 * parts it holds too. The cell is its band, and the mark a ring lights.
 */
export function stopOf(cell: Cell, at: TreemapAt): HoverStop {
	const { box } = cell;
	const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const color = colorOf(cell, at);
	const items = [
		{ key: "value", label: at.measure.label, value: cell.text, bounds: box },
		{ key: "share", label: at.share, value: at.percent(cell.share) },
		...heldItems(cell, at),
	];
	return {
		key: cell.key,
		...centre,
		title: cell.label,
		band: box,
		mark: box,
		items: items.map((item) => ({ ...item, color, ...centre })),
	};
}

/** What a treemap's words are written with: its measure and its percent writer. */
export type Wording = { measure: Measure; percent: Percent };

/**
 * What a treemap's summary speaks of: its rows, sorted by what can be drawn, what Other holds
 * and the name it goes by, and what is left out as too small to find.
 */
export type Folded = Parted & {
	folded: readonly Part[];
	small: readonly Part[];
	/** The Other cell: its name (the host's own Other's, else the chart's own word), its value as written and its share. */
	other: Pick<Cell, "label" | "text" | "share"> | undefined;
};

/** A row by its name. */
const labelOf = (row: TreemapRow) => row.label;

/** "Too expensive, 1,240, 31%": a part as the summary says it. */
const partSaid = (part: Part, at: Wording) =>
	`${part.label}, ${textOf(part, part.value, at.measure)}, ${at.percent(part.share)}`;

/**
 * "Largest: Too expensive, 1,240, 31%": the largest part as written, of two or more. With no
 * one largest (one part, or two largest that read alike), the parts as written, largest first:
 * the first few, the rest counted.
 */
function largestOf(parts: readonly Part[], at: Wording): string | undefined {
	if (parts.length === 0) return undefined;
	const top = topAsWritten(parts, (part) => part.value, at.measure.text);
	if (top === undefined) return `Parts: ${firstFew(parts, (part) => partSaid(part, at))}`;
	return `Largest: ${partSaid(top, at)}`;
}

/**
 * "Largest 3 together: 72%": how few of the largest parts make up half the whole or more, said
 * of four parts or more when it takes two or more of them (one alone is said as the largest).
 */
function halfOf(data: Folded, at: Wording): string | undefined {
	const { parts } = data;
	if (parts.length < 4) return undefined;
	// Found on the shares as floats; the share written is the largest few's added up exactly.
	let sum = 0;
	const count = parts.findIndex((part) => {
		sum += part.share;
		return sum >= 0.5;
	});
	if (count < 1) return undefined;
	const together = data.share(readingOf(parts.slice(0, count + 1))) ?? sum;
	return `Largest ${String(count + 1)} together: ${at.percent(together)}`;
}

/** Some parts added up: their value as written, and their share of the whole. */
type Together = Pick<Cell, "text" | "share">;

/** Some parts with no cell of their own, added up as a reader adds them. */
function togetherOf(parts: readonly Part[], at: Wording & { data: Folded }): Together {
	const sum = readingOf(parts);
	return {
		text: exactText(sum.value, sum.digits, at.measure),
		share: at.data.share(sum) ?? addUp(parts, (part) => part.share),
	};
}

/**
 * "Other: 16 parts, 1,240, 3.1%: Billing, Setup, Docs, Speed, and 12 more": some parts with no
 * cell of their own, after the words for why (`opening`): how many, their sum, its share, and
 * their names. Nothing for none.
 */
function withoutCells(
	opening: string,
	parts: readonly Part[],
	at: Wording & { together: () => Together },
): string | undefined {
	if (parts.length === 0) return undefined;
	const { text, share } = at.together();
	const names = firstFew(parts, labelOf);
	return `${opening}: ${counted(parts.length, "part")}, ${text}, ${at.percent(share)}: ${names}`;
}

/**
 * What the Other cell holds, by its own name ("Other: 16 parts, …", "Other +3: 4 parts, …"),
 * its value and share the cell's own: nothing when it is only the host's own Other, a cell like
 * any other.
 */
function otherSaid(data: Folded, at: Wording): string | undefined {
	const [one] = data.folded;
	const { other } = data;
	if (other === undefined) return undefined;
	if (data.folded.length === 1 && one !== undefined && data.hosted.includes(one)) return undefined;
	return withoutCells(other.label, data.folded, { ...at, together: () => other });
}

/** Whether the cells write shares: some part is above zero. */
const sharedIn = (data: Parted) => data.parts.length + data.hosted.length > 0;

/**
 * "Below zero, not in the shares: Refunds, −$40": a value below zero has no area, so is named
 * with its value, and the shares the cells write, of the parts above zero, leave it out.
 */
function belowOf(data: Folded, measure: Measure): string | undefined {
	const rows = data.below;
	const said = (row: TreemapRow) => `${row.label}, ${textOf(row, row.value ?? 0, measure)}`;
	const head = whySaid("below", sharedIn(data));
	return rows.length === 0 ? undefined : `${head}: ${firstFew(rows, said)}`;
}

/**
 * The rows with no value, by name: a missing value is not zero, and the shares, which are of the
 * parts with a value, leave it out. Said so when shares are written: when some part has one.
 */
function noneOf(data: Folded): string | undefined {
	const head = whySaid("none", sharedIn(data));
	return data.none.length === 0 ? undefined : `${head}: ${firstFew(data.none, labelOf)}`;
}

/**
 * The treemap in words: how many parts and how many have a cell of their own, the largest, how
 * few make up half, what Other holds, the parts too small to draw, and the rows with no area:
 * below zero, at zero, and with no value. A measure whose values do not add up has no whole,
 * so no part is drawn, and it says so.
 */
export function describeTreemap(
	data: Folded,
	at: Wording & { shown: number; adds: boolean },
): string {
	const { parts, zero } = data;
	const opening = [`Treemap of ${at.measure.label}`, shownOf(data.rows.length, at.shown, "part")];
	if (!at.adds)
		return summary(opening, ["Its values do not add up to a whole, so no part is drawn"]);
	return summary(opening, [
		largestOf(parts, at),
		halfOf(data, at),
		otherSaid(data, at),
		withoutCells(whySaid("small"), data.small, {
			...at,
			together: () => togetherOf(data.small, { ...at, data }),
		}),
		belowOf(data, at.measure),
		zero.length === 0 ? undefined : `${whySaid("zero")}: ${firstFew(zero, labelOf)}`,
		noneOf(data),
	]);
}
