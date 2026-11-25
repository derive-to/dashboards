// What a chart works out from its data that does not hang on its size (the data checked and
// cleaned, a stack's parts folded into Other, a flow's graph, a swarm's rows) is worked out once
// a list: a chart drawn again at a new width (a resize) reads its data no more. It is kept by the
// data as given, a list or a table, with what else it hangs on, each the very same thing as
// before or not: a list is read as it was given, so new data is a new list, and a new measure
// or new words work it out again. The time kinds keep their tables cleaned so (`cleanTable`).

/** Where what a kind works out once is kept: by the data, with what else it hung on. */
export type Kept<K extends object, T> = WeakMap<K, { also: readonly unknown[]; made: T }>;

/** Whether two lists hold the same things, each the very same. */
const same = (a: readonly unknown[], b: readonly unknown[]) =>
	a.length === b.length && a.every((thing, i) => Object.is(thing, b[i]));

/**
 * What `make` works out from some data and what else it hangs on (`also`): worked out once for
 * the same data and the same of the rest, kept in `known`, and given again after. Only the last
 * is kept for each list, so a list drawn with a new measure works it out again.
 */
export function once<K extends object, T>(
	known: Kept<K, T>,
	data: K,
	also: readonly unknown[],
	make: () => T,
): T {
	const last = known.get(data);
	if (last !== undefined && same(last.also, also)) return last.made;
	const made = make();
	known.set(data, { also, made });
	return made;
}
