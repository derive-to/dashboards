import { type Percent, topAsWritten } from "../data/format";
import { keyOf, rankable } from "../data/rows";
import { shareOf } from "../data/shares";
import { addUp } from "../data/sum";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, noShare, noValue, summary } from "../describe";
import type { HoverItem, HoverStop, SceneNode } from "../scene/types";
import { rowStop } from "./row-chart";
import { colorOf, type StackAt } from "./stack-marks";
import { placesOf } from "./stack-places";
import type { Bar, Split } from "./stack-split";

// What a stack says: the summary for a reader who cannot see it, and what a pointer finds on a
// row: each part's value and its share of the row, the pointer finding the segment it is on. A
// share is of the values given: in a row with a value missing, a pointer is told so, and the
// summary says the shares leave missing values out.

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
 * segment. In a row with a value missing (`partial`), the share says it is of the values given.
 */
function itemOf(
	cell: Bar["cells"][number],
	at: StackAt & {
		percent: (share: number) => string;
		share: (value: number) => number | null;
		place?: HoverItem["bounds"];
		y: number;
	},
): HoverItem {
	const value = cell.value ?? 0;
	const { place } = at;
	const below = at.arrange !== "grouped" && value < 0;
	const share = at.measure.additive === false || value < 0 ? null : at.share(value);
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

/** A row's values above zero: what its shares are of. */
const aboveZero = (bar: Bar) =>
	bar.cells.flatMap((cell) => (cell.value !== null && cell.value > 0 ? [cell.value] : []));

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
	const partial = bar.unseen.some((unseen) => unseen.why === "none");
	const percent = (part: number) =>
		partial ? at.words.ofValued(at.percent(part)) : at.percent(part);
	const items = bar.cells.flatMap((cell) => {
		const place = placed.get(cell);
		return cell.value === null
			? []
			: [itemOf(cell, { ...at, percent, y, share, ...(place === undefined ? {} : { place }) })];
	});
	const stop = rowStop(bar.label, {
		frame: layout.frame,
		slot,
		key: keyOf(bar),
		items,
		nodes: at.nodes,
		env: at.env,
	});
	return bar.total === null ? stop : { ...stop, note: at.words.total(at.measure.text(bar.total)) };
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
	const top = topAsWritten(totals, (one) => one.total, at.measure.text);
	return top === undefined
		? undefined
		: `Largest row: ${top.bar.label}, ${at.measure.text(top.total)}`;
}

/**
 * Each part's values added up over every row, those below zero left out as they are not drawn,
 * and its share of them all: none for a part with no value of zero or more in any row, and none
 * for any part when the parts add up to nothing.
 */
function partsOf(split: Split, at: Wording) {
	const sums = split.columns.map((column) => {
		const values = split.bars.flatMap((bar) => {
			const value = bar.cells.find((c) => c.column === column)?.value ?? null;
			return value === null || value < 0 ? [] : [value];
		});
		return { column, sum: addUp(values), valued: values.length > 0 };
	});
	const share = shareOf(sums.map((one) => one.sum));
	return sums.flatMap((one) => {
		const part = one.valued ? share(one.sum) : null;
		return part === null ? [] : [{ ...one, share: at.percent(part) }];
	});
}

/** The largest part over all rows and every part's share of them, for a measure that adds up. */
function splitSaid(split: Split, at: Wording): (string | undefined)[] {
	const parts = partsOf(split, at);
	const top = topAsWritten(
		rankable(parts.map((p) => ({ ...p, other: p.column.other }))),
		(p) => p.sum,
		at.measure.text,
	);
	return [
		top === undefined ? undefined : `Largest part: ${top.column.label}, ${top.share} of all`,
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
 * What was folded, left out or not drawn, and what has no value: where shares are written (a
 * measure that adds up, with a value above zero), said to be left out of them.
 */
function asideOf(split: Split): (string | undefined)[] {
	const shared = split.adds && split.bars.some((bar) => bar.length > 0);
	const unseen = split.bars.flatMap((bar) => bar.unseen);
	const below = unseen.filter((u) => u.why === "below");
	const labels = (parts: readonly { label: string }[]) => parts.map((p) => p.label).join(", ");
	return [
		split.folded.length === 0
			? undefined
			: `Other holds ${counted(split.folded.length, "part")}: ${labels(split.folded)}`,
		split.dropped.length === 0
			? undefined
			: `Past the palette, not drawn: ${labels(split.dropped)}`,
		below.length === 0
			? undefined
			: `Below zero, not drawn: ${below.map((u) => `${u.label}, ${u.text}`).join("; ")}`,
		(shared ? noShare : noValue)(split.missing, "value"),
	];
}

/**
 * The chart in words: what it is of, how many rows by how many parts, the largest row and the
 * largest part with every part's share of all, what Other holds, and what is not drawn and why.
 * A measure that does not add up is said by its highest value, and says why its parts stand
 * side by side when they were asked to stack.
 */
export function describeStack(
	split: Split,
	at: Wording & { parts: number; shown: number },
): string {
	const apart =
		!split.adds && at.asked !== undefined && at.asked !== "grouped"
			? "Its values do not add up, so the parts stand side by side"
			: undefined;
	const said = split.adds
		? [largestRow(split, at), ...splitSaid(split, at)]
		: [apart, highestOf(split, at)];
	return summary(openingOf(split, at), [...said, ...asideOf(split)]);
}
