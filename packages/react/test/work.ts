// Work counted, not timed, so no load on the machine can blur it: every lookup, write and add of a
// map or a set is a unit of work. A book of palette places, and the readers of a tile's answer,
// keep what they work out in nothing else, so a search that walks all it has kept for each new
// thing shows here as work that grows with the square of the things.

/** The methods work is counted in. */
const COUNTED: readonly (readonly [object, string])[] = [
	[Map.prototype, "get"],
	[Map.prototype, "set"],
	[Map.prototype, "has"],
	[Map.prototype, "delete"],
	[Set.prototype, "add"],
	[Set.prototype, "has"],
];

/** How many map and set operations a task does. */
export function collectionWork(task: () => unknown): number {
	let count = 0;
	const tally = ([owner, name]: readonly [object, string]) => {
		const real: unknown = Reflect.get(owner, name);
		if (typeof real !== "function") throw new TypeError(`No method ${name} to count.`);
		Reflect.set(owner, name, function counted(this: unknown, ...args: unknown[]): unknown {
			count += 1;
			const result: unknown = Reflect.apply(real, this, args);
			return result;
		});
		return () => Reflect.set(owner, name, real);
	};
	const restore = COUNTED.map((method) => tally(method));
	try {
		task();
	} finally {
		for (const undo of restore) undo();
	}
	return count;
}
