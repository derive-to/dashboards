import { exactText, type Reading, readingOf } from "../data/digits";
import { type Percent, topAsWritten } from "../data/format";
import { keyOf, rankable } from "../data/rows";
import { type Share, shareAside, shareOf, sharesOfParts } from "../data/shares";
import type { Measure } from "../data/types";
import { type AllWords, ENGLISH } from "../data/words";
import { counted, firstFew, summary, whySaid } from "../describe";
import { OTHER } from "../scene/paint";
import type { HoverItem, HoverStop, SceneNode } from "../scene/types";
import { rowStop } from "./row-chart";
import { colorOf, type StackAt } from "./stack-marks";
import { placesOf } from "./stack-places";
import type { Bar, Cell, Split } from "./stack-split";

// What a stack says: the summary for a reader who cannot see it, and what a pointer finds on a
// row: each part's value and its share of the row, the pointer finding the segment it is on. A
// share is of the row's values above zero: in a row with a value missing or below zero, a
// pointer is told so, and the summary names those values as left out of the shares.

/** What a stack's words are written with: its measure, its percent writer, its words, and how its bars stand (and were asked to). */
export type Wording = {
	measure: Measure;
	percent: Percent;
	words: AllWords;
	arrange: StackAt["arrange"];
	asked: StackAt["arrange"] | undefined;
};

/**
 * A part's value in a row, as a pointer is shown it: its share of the row too, or why it has no
 * segment. In a row with a value missing or below zero, the share says what it is of.
 */
function itemOf(
	cell: Cell,
	at: StackAt & {
		percent: (share: number) => string;
		share: Share;
		place?: HoverItem["bounds"];
		y: number;
	},
): HoverItem {
	const value = cell.value ?? 0;
	const { place } = at;
	const below = at.arrange !== "grouped" && value < 0;
	const share = at.measure.additive === false || value < 0 ? null : at.share({ ...cell, value });
	return {
		key: cell.column.key,
		label: cell.column.label,
		value: cell.written(),
		color: colorOf(cell.column, at),
		x: place === undefined ? at.layout.x(0) : place.x + place.width / 2,
		y: place === undefined ? at.y : place.y + place.height / 2,
		...(place === undefined ? {} : { bounds: place }),
		...(below ? { aside: at.words.belowZero } : share === null ? {} : { aside: at.percent(share) }),
	};
}

/**
 * A row's values for the parts left out past the palette, each said "not shown": a pointer and a
 * screen reader are told the value the picture has no colour to draw. Grey, the colour of no part.
 */
const pastItems = (bar: Bar, at: StackAt & { y: number }): HoverItem[] =>
	bar.past.flatMap((cell) =>
		cell.value === null
			? []
			: [
					{
						key: cell.key,
						label: cell.label,
						value: cell.written(),
						color: OTHER,
						x: at.layout.x(0),
						y: at.y,
						aside: at.words.unshown,
					},
				],
	);

/** A row's values above zero, as a reader reads them: what its shares are of. */
const aboveZero = (bar: Bar): Reading[] =>
	bar.cells.flatMap((cell) =>
		cell.value !== null && cell.value > 0 ? [{ ...cell, value: cell.value }] : [],
	);

/** What a pointer finds on a row: every part with a value, at its segment; the row's total beside its name. */
export function stopOf(
	bar: Bar,
	slot: number,
	at: StackAt & { percent: Percent; nodes: readonly SceneNode[] },
): HoverStop {
	const { layout } = at;
	const placed = new Map(
		placesOf(bar, { layout, slot, arrange: at.arrange }).map((p) => [p.cell, p.box]),
	);
	const y = layout.frame.middle(slot);
	const share = shareOf(aboveZero(bar));
	// A row's shares are of its values above zero: said so beside each when one is missing or below zero.
	const of = sharesOfParts([...bar.unseen, ...bar.below].map((one) => one.why));
	const aside = shareAside(of, at.words);
	const percent = (part: number) => aside(at.percent(part));
	const items = [
		...bar.cells.flatMap((cell) => {
			const place = placed.get(cell);
			return cell.value === null
				? []
				: [itemOf(cell, { ...at, percent, y, share, ...(place === undefined ? {} : { place }) })];
		}),
		...pastItems(bar, { ...at, y }),
	];
	const stop = rowStop(bar.label, {
		frame: layout.frame,
		slot,
		key: keyOf(bar),
		items,
		nodes: at.nodes,
		env: at.env,
	});
	if (bar.total === null) return stop;
	return {
		...stop,
		note: at.words.total(exactText(bar.total.value, bar.total.digits, at.measure)),
	};
}

/** How the summary opens: what it is, of what, and how many rows by how many parts. */
function openingOf(split: Split, at: Wording & { parts: number; shown: number }) {
	const what = {
		stacked: `Stacked bars of ${at.measure.label}`,
		share: `Stacked bars of ${at.measure.label} as shares of each row`,
		grouped: `Grouped bars of ${at.measure.label}`,
	}[at.arrange];
	const rows = split.bars.length;
	const shown = at.shown > 0 && at.shown < rows ? `${counted(at.shown, "row")} shown` : undefined;
	return [what, `${counted(rows, "row")} by ${counted(at.parts, "part")}`, shown];
}

/** The row with the largest total, as written; none of one row, of Other, or among two that read alike. */
function largestRow(split: Split, at: Wording): string | undefined {
	const totals = rankable(split.bars).flatMap((bar) =>
		bar.total === null ? [] : [{ bar, total: bar.total }],
	);
	const top = topAsWritten(totals, (one) => one.total.value, at.measure.text);
	if (top === undefined) return undefined;
	return `Largest row: ${top.bar.label}, ${exactText(top.total.value, top.total.digits, at.measure)}`;
}

/**
 * Each part's values added up over every row, those below zero left out as they are not drawn,
 * and its share of them all: none for a part with no value of zero or more in any row, and none
 * for any part when the parts add up to nothing.
 */
function partsOf(split: Split, at: Wording) {
	const sums = split.columns.map((column, c) => {
		const values = split.bars.flatMap((bar): Reading[] => {
			const cell = bar.cells[c];
			return cell === undefined || cell.value === null || cell.value < 0
				? []
				: [{ ...cell, value: cell.value }];
		});
		return { column, sum: readingOf(values), valued: values.length > 0 };
	});
	const share = shareOf(sums.map((one) => one.sum));
	return sums.flatMap((one) => {
		const part = one.valued ? share(one.sum) : null;
		return part === null ? [] : [{ ...one, share: at.percent(part) }];
	});
}

/**
 * What a stack's shares are of, by why each value not in them is not, as a pointer says it
 * beside each share (`shareAside`): of all, of those with a value, or of those above zero.
 */
function ofSaid(split: Split): (percent: string) => string {
	const whys = split.bars.flatMap((bar) => [...bar.unseen, ...bar.below]).map((u) => u.why);
	const of = sharesOfParts(whys);
	// The summary is English, whatever words the picture is drawn with.
	return of === "all" ? (percent) => `${percent} of all` : shareAside(of, ENGLISH);
}

/** The largest part over all rows and every part's share of them, for a measure that adds up. */
function splitSaid(split: Split, at: Wording): (string | undefined)[] {
	const parts = partsOf(split, at);
	const top = topAsWritten(
		rankable(parts.map((p) => ({ ...p, other: p.column.other }))),
		(p) => p.sum.value,
		at.measure.text,
	);
	return [
		top === undefined
			? undefined
			: `Largest part: ${top.column.label}, ${ofSaid(split)(top.share)}`,
		parts.length === 0
			? undefined
			: `Parts: ${parts.map((p) => `${p.column.label}, ${p.share}`).join("; ")}`,
	];
}

/** The highest value of a measure that does not add up: "Highest: Pro · Monthly, 4.2%". */
function highestOf(split: Split, at: Wording): string | undefined {
	const cells = rankable(split.bars).flatMap((bar) =>
		bar.cells.flatMap((cell) =>
			cell.value === null || cell.column.other ? [] : [{ bar, cell, value: cell.value }],
		),
	);
	const top = topAsWritten(cells, (one) => one.value, at.measure.text);
	return top === undefined
		? undefined
		: `Highest: ${top.bar.label} · ${top.cell.column.label}, ${top.cell.written()}`;
}

/**
 * The values below zero, by row and part with their values, the values missing, and the values
 * of zero, by row and part: in the groups the line under the rows names them in. Where shares
 * are written (a measure that adds up, with a value above zero), a value missing or below zero
 * is said to be left out of them, a value below zero drawn side by side too, while a zero is in
 * them, at none; with none written, a value below zero is named only where it is not drawn.
 */
function unseenSaid(split: Split): (string | undefined)[] {
	const shared = split.adds && split.bars.some((bar) => bar.length > 0);
	const below = shared
		? split.bars.flatMap((bar) => bar.below)
		: split.bars.flatMap((bar) => bar.unseen.filter((u) => u.why === "below"));
	const none = split.bars.flatMap((bar) => bar.unseen.filter((u) => u.why === "none"));
	const zero = split.bars.flatMap((bar) => bar.zero);
	const said = (
		why: "none" | "below" | "zero",
		list: readonly { label: string; text: string }[],
	) => {
		const name = (u: { label: string; text: string }) =>
			why === "below" ? `${u.label}, ${u.text}` : u.label;
		const left = why !== "zero" && shared;
		return list.length === 0 ? undefined : `${whySaid(why, left)}: ${firstFew(list, name)}`;
	};
	return [said("below", below), said("none", none), said("zero", zero)];
}

/** What was folded or left out past the palette, and what is not drawn or not in the shares. */
function asideOf(split: Split): (string | undefined)[] {
	const label = (part: { label: string }) => part.label;
	return [
		split.folded.length === 0
			? undefined
			: `Other holds ${counted(split.folded.length, "part")}: ${firstFew(split.folded, label)}`,
		split.dropped.length === 0
			? undefined
			: `${whySaid("past")}: ${firstFew(split.dropped, label)}`,
		...unseenSaid(split),
	];
}

/**
 * What a stack says that hangs on no size: the largest row and the largest part with every
 * part's share of all, what Other holds, and what is not drawn and why. A measure that does not
 * add up is said by its highest value, and says why its parts stand side by side when they were
 * asked to stack. Each part's values are added up over every row, so it is worked out once a
 * stack (`once`), not again at each new size.
 */
export function stackSaid(split: Split, at: Wording): (string | undefined)[] {
	const apart =
		!split.adds && at.asked !== undefined && at.asked !== "grouped"
			? "Its values do not add up, so the parts stand side by side"
			: undefined;
	const said = split.adds
		? [largestRow(split, at), ...splitSaid(split, at)]
		: [apart, highestOf(split, at)];
	return [...said, ...asideOf(split)];
}

/**
 * The chart in words: what it is of, how many rows by how many parts and how many are shown,
 * then what it says that hangs on no size (`stackSaid`).
 */
export function describeStack(
	split: Split,
	at: Wording & { parts: number; shown: number; said: readonly (string | undefined)[] },
): string {
	return summary(openingOf(split, at), at.said);
}
