// What a chart works out from its data that does not hang on its size (the data checked and
// cleaned, a stack's parts folded into Other, a flow's graph, a swarm's rows) is worked out once
// a list: a chart drawn again at a new width (a resize) does not work it out again. It is kept by
// the data with what else it hangs on, each the very same thing as before or not, so a new
// measure or new words work it out again. What is kept by data a host gave (`onceGiven`) is kept
// with what the data held too: a list changed in place (a value set, a row pushed) is read
// again, never drawn as it was. Seeing that it is unchanged reads each thing it holds once, and
// makes nothing. What is kept by what a chart made of it (its cleaned rows) is kept by that
// alone (`once`). What hangs on the data, the width it is drawn at and one of a few choices
// besides (a swarm's handfuls of a row, by how many points a dot stands for) is kept for each
// choice at the last width only (`onceEach`): a host that keeps its data and is resized across
// many widths holds one width's worth, never every width's.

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

/**
 * How deep a host's data is read to see it is unchanged: deep enough for every value a kind takes
 * (a stack's `values[row][part]`, a table's `series[s].values[i]`, a bucket's `x.buckets[i].to`).
 */
const DEPTH = 4;

/**
 * Walks what some data holds, in one fixed order: the data, and then, down to `DEPTH`, each
 * list's length and each of its entries, each object's every key and value; `next` is asked of
 * each and stops the walk when it says no. Whether it walked to the end.
 */
function walk(thing: unknown, depth: number, next: (one: unknown) => boolean): boolean {
	if (!next(thing)) return false;
	if (depth >= DEPTH || typeof thing !== "object" || thing === null) return true;
	return Array.isArray(thing) ? walkList(thing, depth, next) : walkFields(thing, depth, next);
}

/** Walks a list's length and each of its entries (`walk`). */
function walkList(list: readonly unknown[], depth: number, next: (one: unknown) => boolean) {
	if (!next(list.length)) return false;
	for (let i = 0; i < list.length; i += 1) if (!walk(list[i], depth + 1, next)) return false;
	return true;
}

/** Walks an object's every key and value (`walk`). */
function walkFields(thing: object, depth: number, next: (one: unknown) => boolean) {
	for (const key in thing)
		if (!next(key) || !walk(Reflect.get(thing, key), depth + 1, next)) return false;
	return true;
}

/** What some data holds, in the order `walk` reads it. */
function heldBy(data: object): unknown[] {
	const held: unknown[] = [];
	walk(data, 0, (one) => {
		held.push(one);
		return true;
	});
	return held;
}

/** Whether some data holds what it held: each thing it holds the very same, and no more. */
function holds(data: object, held: readonly unknown[]): boolean {
	let at = 0;
	const whole = walk(data, 0, (one) => Object.is(one, held[at++]));
	return whole && at === held.length;
}

/** Where what a kind works out once from data a host gave is kept: by the data, with what else it hung on and what the data held. */
export type KeptGiven<K extends object, T> = WeakMap<
	K,
	{ also: readonly unknown[]; held: readonly unknown[]; made: T }
>;

/**
 * What `make` works out from data a host gave and what else it hangs on (`also`): worked out
 * once for the same data holding the same things and the same of the rest, kept in `known`, and
 * given again after. Data changed in place since is worked out again, as new data is.
 */
export function onceGiven<K extends object, T>(
	known: KeptGiven<K, T>,
	data: K,
	also: readonly unknown[],
	make: () => T,
): T {
	const last = known.get(data);
	if (last !== undefined && same(last.also, also) && holds(data, last.held)) return last.made;
	const made = make();
	known.set(data, { also, held: heldBy(data), made });
	return made;
}

/**
 * Where what a kind works out once for each of a few choices at one place is kept: by the data,
 * then the last place it was worked out at, then by the choice.
 */
export type KeptEach<K extends object, T> = WeakMap<K, { place: string; each: Map<string, T> }>;

/**
 * What `make` works out from some data for one choice (`key`) at one place (`place`: what every
 * choice hangs on besides the data, such as the width it is drawn at): worked out once for each
 * choice of the same data at the same place, kept in `known`, and given again after. Only the
 * last place's choices are kept: a search that tries the same few again at one width works none
 * of them out again, and a width left behind is let go.
 */
export function onceEach<K extends object, T>(
	known: KeptEach<K, T>,
	data: K,
	at: { place: string; key: string },
	make: () => T,
): T {
	let kept = known.get(data);
	if (kept?.place !== at.place) {
		kept = { place: at.place, each: new Map<string, T>() };
		known.set(data, kept);
	}
	const last = kept.each.get(at.key);
	if (last !== undefined) return last;
	const made = make();
	kept.each.set(at.key, made);
	return made;
}
