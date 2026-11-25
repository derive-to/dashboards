import { ChartInputError } from "./input-error";

// What every row, step or point a chart is given has in common: the label it is drawn with,
// and the name the data knows it by. Two rows may share a label; no two share a key. This file
// owns identity: what a thing's key is, what the key of a thing in two parts is (a cell, a bar
// of one series in one bucket), the refusal of two things of one key, and the order rows are
// ranked in. It also says where a list of values ends, which every "last value" in a chart asks.

/** A thing a chart draws one of: a row, a step, a point. */
export type Named = {
	label: string;
	/** Its name in the data, when two may share a label; its label when left out. */
	key?: string;
};

/** A thing's identity: its key, else its label. A hover stop, a focus and a mark all use this. */
export const keyOf = (thing: Named) => thing.key ?? thing.label;

/**
 * What makes two things of a list one, and how the refusal names them: where they were given
 * (`list`), what is the same in both (`same`), the path from a thing to it (`field`: ".key" for
 * a key, nothing for a pair a whole row gives), what each was expected to be, and what the first
 * of the two gives.
 */
export type Twins<T> = {
	list: string;
	same: (thing: T) => string;
	field: string;
	expected: string;
	first: (thing: T) => string;
};

/**
 * Things told apart by their key: two of one key are twins. `list` names where they were given,
 * and `one` what one of them is.
 */
export const byKey = (list: string, one: string): Twins<Named> => ({
	list,
	same: keyOf,
	field: ".key",
	expected: `a key no other ${one} has`,
	first: (thing) => `has "${keyOf(thing)}"`,
});

/**
 * How two of one pair are refused, by the pair's two names: what one pair has, and what the
 * first of the two gives. Written once a rule, beside it (a stack's long rows, a flow's links),
 * and said in the same words wherever the rule is checked (a tile's answer read as either).
 */
export type PairWords = { expected: string; first: (one: string, other: string) => string };

/**
 * Things told apart by a pair of names (a stack's row and part, a flow's two ends): two of one
 * pair are twins, said in the pair's own words. Two pairs are one when their names are, or when
 * `same` says so (a tile's answer tells its values apart by their raw cells).
 */
export const byPair = <T>(
	list: string,
	pair: {
		names: (thing: T) => readonly [string, string];
		words: PairWords;
		same?: (thing: T) => string;
	},
): Twins<T> => ({
	list,
	same: pair.same ?? ((thing) => pairKey(...pair.names(thing))),
	field: "",
	expected: pair.words.expected,
	first: (thing) => pair.words.first(...pair.names(thing)),
});

/**
 * Refuses two things that are one, at the second's path (`rows[3].key`), naming the first: a
 * thing is found by what makes it one (its key, for a host's `onSelect`, a part in every row of
 * a stack, a series' column; a pair, for a stack's long row or a flow's link), so it names one
 * thing, and two are never drawn as one nor added up in silence.
 */
export function refuseTwins<T>(things: readonly T[], twins: Twins<T>): void {
	const first = new Map<string, { at: number; thing: T }>();
	for (const [i, thing] of things.entries()) {
		const same = twins.same(thing);
		const before = first.get(same);
		if (before !== undefined)
			throw new ChartInputError(
				`${twins.list}[${String(i)}]${twins.field}`,
				`Expected ${twins.expected}; ${twins.list}[${String(before.at)}] ${twins.first(before.thing)}.`,
			);
		first.set(same, { at: i, thing });
	}
}

/** The place of the last value there is in a list; -1 when there is none. */
export const lastAt = (values: readonly (number | null)[]) =>
	values.findLastIndex((v) => v !== null);

/**
 * The identity of a thing in two parts: a series and a bucket, a row and a column. Written so
 * no two pairs can read alike, whatever is in their parts: a label may hold any character. The
 * first part's length leads ("2:r0c19"), so where it ends is known, and nothing is escaped: a
 * picture writes the key on every cell.
 */
export const pairKey = (first: string, second: string) =>
	`${String(first.length)}:${first}${second}`;

/**
 * The key of the Other a chart makes of what it folds, when the host gave none: written in two
 * parts (`pairKey`), as no plain label reads, and one key however many it holds, so a picture
 * of thousands folded writes it once in a few characters. What it holds is in `scene.left`.
 */
export const OTHER_KEY = pairKey("other", "");

/** Two texts in a fixed order that does not hang on the reader's locale. */
export const textOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Two things in the order of their keys (`keyOf`): what breaks a tie, so the same things in any order draw alike. */
export const keyOrder = (a: Named, b: Named) => textOrder(keyOf(a), keyOf(b));

/**
 * Rows in ranked order: those with a value to rank by first, largest first, then those with
 * none, then those `last` names (Other). Ties are broken by `tie` when it is given (a chart that
 * draws the same picture whatever order its rows come in breaks them by key); else ties, and
 * every row when the order is given, keep the order they came in.
 */
export function ranked<T>(
	rows: readonly T[],
	by: {
		value: (row: T) => number | null;
		given: boolean;
		last?: (row: T) => boolean;
		tie?: (a: T, b: T) => number;
	},
): T[] {
	const group = (row: T) => {
		if (by.last?.(row) === true) return 2;
		return by.value(row) === null && !by.given ? 1 : 0;
	};
	const size = (row: T) => (by.given ? 0 : (by.value(row) ?? 0));
	const tie = (a: T, b: T) => (by.given || by.tie === undefined ? 0 : by.tie(a, b));
	return rows
		.map((row, index) => ({ row, index }))
		.toSorted(
			(a, b) =>
				group(a.row) - group(b.row) ||
				size(b.row) - size(a.row) ||
				tie(a.row, b.row) ||
				a.index - b.index,
		)
		.map(({ row }) => row);
}

/** The things that may be ranked: Other is what was left over, so it is never the highest or the lowest. */
export const rankable = <T extends { other?: boolean }>(things: readonly T[]): T[] =>
	things.filter((thing) => thing.other !== true);

/**
 * Whether a thing of a whole is Other, what was left over: as the host's `other` flag says,
 * either way; with no flag, when its name is the host's own word for Other (`words.other`,
 * "Sonstige" for a host that draws in German, "Other" by default). A parts chart, a treemap and
 * a stack read a host's Other by this.
 */
export const isOther = (thing: Named & { other?: boolean }, other: string) =>
	thing.other ?? thing.label.trim().toLowerCase() === other.toLowerCase();

/** Some things with Other after the rest, in the order given otherwise: Other is what was left over, so it comes last in a ranking, and on top of a stack. */
export const otherLast = <T extends { other?: boolean }>(things: readonly T[]): T[] => [
	...things.filter((thing) => thing.other !== true),
	...things.filter((thing) => thing.other === true),
];
