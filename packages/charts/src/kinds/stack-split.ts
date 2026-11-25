import { digitsSum, exactText, type Reading, readingOf } from "../data/digits";
import { most } from "../data/range";
import { keyOf, keyOrder, pairKey, ranked } from "../data/rows";
import { addUp } from "../data/sum";
import type { Measure, Value } from "../data/types";
import type { AllWords } from "../data/words";
import { type Grid, type StackPart, type StackRow, type StackSort, valueText } from "./stack-data";
import { type Column, columnsOf } from "./stack-fold";

export type { Column } from "./stack-fold";

// A stack worked out before anything is drawn: the parts as drawn (columns, `stack-fold.ts`),
// each row's value for each (Other's its parts' added up), its length and its total, and the
// rows in the order they are drawn. A missing value is not zero and has no segment; in a stack a
// value below zero has no length either, nor anywhere does a value of zero, and each is kept
// aside so the chart can name them.

/**
 * A row's value for a column, and how it is written: worked out only when read (a pointer's
 * stop, the summary's highest), so a stack of many rows writes the values of the rows it draws.
 * Its digits are as a reader reads it (`Reading`): Other's, its parts' added up.
 */
export type Cell = Omit<Reading, "value"> & { column: Column; value: Value; written: () => string };

/** A value given that has no mark, or none in the shares, by why: missing, below zero, or zero. Named "Row · Part". */
type Unseen = { key: string; label: string; why: "none" | "below" | "zero"; text: string };

/**
 * A row's value for a part left out past the palette (a measure that does not add up has no
 * Other to fold it into), and how it is written: said in its tooltip and the reader's table.
 */
type PastCell = { key: string; label: string; value: Value; written: () => string };

/** A row as drawn: its values a column, what its segments add up to, and its total. */
export type Bar = StackRow & {
	/** Its place among the rows given. */
	index: number;
	cells: readonly Cell[];
	/** What its values above zero add up to: its stacked bar's length. */
	length: number;
	/** How many of its values are above zero: the segments its stack draws, a parting between each two. */
	segments: number;
	/**
	 * Its total, when it has every value (and in a stack none below zero), with its digits added
	 * exactly when each came as decimal text: else no total is known.
	 */
	total: Reading | null;
	/** What it is ranked by: its length for a measure that adds up, its largest value for one that does not. */
	rank: Value;
	/** Its values with no mark: missing, or, in a stack, below zero. */
	unseen: readonly Unseen[];
	/**
	 * Its values below zero, drawn side by side or not: none of them is in the row's shares,
	 * which are of its values above zero.
	 */
	below: readonly Unseen[];
	/** Its values of zero, which have no length and are in its shares, at none of them. */
	zero: readonly Unseen[];
	/** Its values for the parts left out past the palette, in the parts' order. */
	past: readonly PastCell[];
};

export type Split = {
	columns: readonly Column[];
	/** The rows in the order they are drawn. */
	bars: readonly Bar[];
	/** The parts folded into Other, in the order given. */
	folded: readonly StackPart[];
	/** The parts left out: past the palette, of a measure that does not add up. */
	dropped: readonly StackPart[];
	adds: boolean;
};

/** What a stack is worked out with. */
export type SplitRule = {
	measure: Measure;
	words: AllWords;
	sort: StackSort | undefined;
	/** Whether the bars are stacks, where a value below zero has no length. */
	stacks: boolean;
};

/** A row's value for a column: a part's own, or the values Other holds added up (in a stack, those of zero or more). */
function cellOf(data: Grid, at: { row: number; column: Column; rule: SplitRule }): Cell {
	const { row, column } = at;
	const given = column.from.map((p) => ({
		value: data.values[row]?.[p] ?? null,
		digits: data.digits[row]?.[p],
	}));
	const [only] = column.from;
	if (column.from.length === 1 && only !== undefined) {
		const value = data.values[row]?.[only] ?? null;
		const written = () =>
			value === null ? "" : valueText(data, { row, part: only, value }, at.rule.measure);
		return { column, value, digits: data.digits[row]?.[only], written };
	}
	// In a stack, a value below zero has no length and is named apart; side by side, Other is
	// what its parts come to, losses and all.
	const kept = given.flatMap((one) =>
		one.value !== null && (one.value >= 0 || !at.rule.stacks) ? [{ ...one, value: one.value }] : [],
	);
	if (kept.length === 0) return { column, value: null, written: () => "" };
	const sum = readingOf(kept);
	return { column, ...sum, written: () => exactText(sum.value, sum.digits, at.rule.measure) };
}

/** The values a row was given that are missing, below zero or zero, by why, named by row and part. */
function unseenOf(data: Grid, at: { row: number; parts: readonly number[]; rule: SplitRule }) {
	const { row, rule } = at;
	const given = data.rows[row] ?? { label: "" };
	return at.parts.flatMap((p): Unseen[] => {
		const part = data.parts[p];
		const value = data.values[row]?.[p] ?? null;
		if (part === undefined || (value !== null && value > 0)) return [];
		const named = {
			key: pairKey(keyOf(part), keyOf(given)),
			label: `${given.label} · ${part.label}`,
		};
		if (value === null) return [{ ...named, why: "none", text: "" }];
		const text = valueText(data, { row, part: p, value }, rule.measure);
		return [{ ...named, why: value === 0 ? "zero" : "below", text }];
	});
}

/**
 * A row's total, when it has every value (and in a stack none below zero): its values added up,
 * with their digits added exactly when each came as decimal text; none when it is too large for
 * a number and has no digits to write it by.
 */
function totalOf(data: Grid, row: number, drawn: readonly number[]): Reading | null {
	const value = addUp(drawn, (p) => data.values[row]?.[p] ?? 0);
	const digits = digitsSum(
		drawn.map((p) => ({ value: data.values[row]?.[p] ?? 0, digits: data.digits[row]?.[p] })),
	);
	return Number.isFinite(value) || digits !== undefined ? { value, digits } : null;
}

/** A row's values for the parts left out past the palette. */
const pastOf = (data: Grid, row: number, at: { dropped: readonly number[]; rule: SplitRule }) =>
	at.dropped.flatMap((p): PastCell[] => {
		const part = data.parts[p];
		if (part === undefined) return [];
		const value = data.values[row]?.[p] ?? null;
		const written = () =>
			value === null ? "" : valueText(data, { row, part: p, value }, at.rule.measure);
		return [{ key: keyOf(part), label: part.label, value, written }];
	});

/** A row as drawn. */
function barOf(
	data: Grid,
	row: number,
	at: {
		columns: readonly Column[];
		drawn: readonly number[];
		dropped: readonly number[];
		rule: SplitRule & { adds: boolean };
	},
): Bar {
	const { rule } = at;
	const cells = at.columns.map((column) => cellOf(data, { row, column, rule }));
	const given = unseenOf(data, { row, parts: at.drawn, rule });
	// Side by side, a value below zero is drawn, as a bar to the left of zero.
	const unseen = given.filter((one) => one.why === "none" || (one.why === "below" && rule.stacks));
	const below = given.filter((one) => one.why === "below");
	const values = cells.flatMap((c) => (c.value === null ? [] : [c.value]));
	const length = addUp(values.filter((v) => v > 0));
	const whole = at.drawn.map((p) => data.values[row]?.[p] ?? null);
	const complete = rule.adds && unseen.length === 0 && whole.every((v) => v !== null);
	const rank = rule.adds
		? values.some((v) => v > 0)
			? length
			: null
		: values.length === 0
			? null
			: most(values);
	return {
		...(data.rows[row] ?? { label: "" }),
		index: row,
		cells,
		length,
		segments: values.filter((v) => v > 0).length,
		total: complete ? totalOf(data, row, at.drawn) : null,
		rank,
		unseen,
		below,
		zero: given.filter((one) => one.why === "zero"),
		past: pastOf(data, row, at),
	};
}

/** The stack worked out: its columns, its rows in drawing order, and what was folded or left out. */
export function splitOf(data: Grid, rule: SplitRule): Split {
	const adds = rule.measure.additive !== false;
	const { columns, folded, dropped } = columnsOf(data, { ...rule, adds });
	const drawn = data.parts.map((_p, i) => i).filter((p) => !dropped.includes(p));
	const bars = data.rows.map((_r, row) =>
		barOf(data, row, { columns, drawn, dropped, rule: { ...rule, adds } }),
	);
	return {
		columns,
		bars: ranked(bars, {
			value: (b) => b.rank,
			given: rule.sort !== "value",
			last: (b) => b.other === true,
			tie: keyOrder,
		}),
		folded: folded.flatMap((p) => data.parts[p] ?? []),
		dropped: dropped.flatMap((p) => data.parts[p] ?? []),
		adds,
	};
}
