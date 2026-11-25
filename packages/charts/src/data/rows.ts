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
 * Refuses two things of one key, at the second's path (`rows[3].key`): a thing is found by its
 * key (a host's `onSelect`, a part in every row of a stack, a series' column), so a key names
 * one thing. `list` names where they were given, and `one` what one of them is.
 */
export function refuseTwins(things: readonly Named[], at: { list: string; one: string }): void {
	const first = new Map<string, number>();
	for (const [i, thing] of things.entries()) {
		const key = keyOf(thing);
		const before = first.get(key);
		if (before !== undefined)
			throw new ChartInputError(
				`${at.list}[${String(i)}].key`,
				`Expected a key no other ${at.one} has; ${at.list}[${String(before)}] has "${key}".`,
			);
		first.set(key, i);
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

/**
 * Rows in ranked order: those with a value to rank by first, largest first, then those with
 * none, then those `last` names (Other); ties, and every row when the order is given, keep the
 * order they came in.
 */
export function ranked<T>(
	rows: readonly T[],
	by: { value: (row: T) => number | null; given: boolean; last?: (row: T) => boolean },
): T[] {
	const group = (row: T) => {
		if (by.last?.(row) === true) return 2;
		return by.value(row) === null && !by.given ? 1 : 0;
	};
	const size = (row: T) => (by.given ? 0 : (by.value(row) ?? 0));
	return rows
		.map((row, index) => ({ row, index }))
		.toSorted(
			(a, b) => group(a.row) - group(b.row) || size(b.row) - size(a.row) || a.index - b.index,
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
