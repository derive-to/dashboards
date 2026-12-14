import { LISTS } from "./lists";

// A query as it may be written. A stored query has an id on every entry, every order entry and
// every node of its filters, so an edit addresses each by id. Whoever writes one (an agent, a
// page's author, a host's code) may leave out what has one obvious value, and it is filled in as
// the query is read: its kind, since there is one; an entry's id, which defaults to its position
// (m1, d2, c1), as a question's are; an order entry's id and a filter node's, each the first
// free one of its own (o1, f1); and a filter given as a list of conditions is all of them. What
// was written is kept exactly, so a query with all of it reads as it was. Everything else is
// the schema's to judge: nothing here refuses.

type Loose = Record<string, unknown>;

export const isObject = (v: unknown): v is Loose =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** A filter given as a list of conditions is all of them. Anything else is as it came. */
const allOf = (filter: unknown): unknown => (Array.isArray(filter) ? { all: filter } : filter);

/** The query with each filter that came as a list, its own or a measure's, read as all of its conditions. */
export function listedFilters(raw: Loose): Loose {
	const measures = raw["measures"];
	return {
		...raw,
		...("filters" in raw ? { filters: allOf(raw["filters"]) } : {}),
		...(Array.isArray(measures)
			? {
					measures: measures.map((m: unknown) =>
						isObject(m) && "filter" in m ? { ...m, filter: allOf(m["filter"]) } : m,
					),
				}
			: {}),
	};
}

/** The nodes straight under a filter node, whichever key holds them. */
function under(node: Loose): unknown[] {
	const lists = [node["all"], node["any"]].flatMap((list) =>
		Array.isArray(list) ? Array.from<unknown>(list) : [],
	);
	const wheres = [node["some"], node["none"]].flatMap((part) =>
		isObject(part) ? [part["where"]] : [],
	);
	return [...lists, node["not"], ...wheres];
}

/** Every id the nodes of a filter were given. */
function givenIds(node: unknown): string[] {
	if (!isObject(node)) return [];
	const id = node["id"];
	return [
		...(typeof id === "string" ? [id] : []),
		...under(node).flatMap((part) => givenIds(part)),
	];
}

/** Gives the first id of a letter that is not taken, and then the next: f1, f2, skipping any in `taken`. */
function freeIds(letter: string, taken: ReadonlySet<string>): () => string {
	let n = 0;
	return () => {
		do n += 1;
		while (taken.has(`${letter}${String(n)}`));
		return `${letter}${String(n)}`;
	};
}

/** A node's parts, each node under it read by `read`. */
function withUnder(node: Loose, read: (node: unknown) => unknown): Loose {
	const list = (key: "all" | "any") =>
		Array.isArray(node[key]) ? { [key]: node[key].map(read) } : {};
	const where = (key: "some" | "none") => {
		const part = node[key];
		return isObject(part) && "where" in part
			? { [key]: { ...part, where: read(part["where"]) } }
			: {};
	};
	return {
		...node,
		...list("all"),
		...list("any"),
		...("not" in node ? { not: read(node["not"]) } : {}),
		...where("some"),
		...where("none"),
	};
}

/**
 * A filter with an id on every node: each that had none is given the first free one (f1, f2),
 * in reading order, a node before the nodes under it. The ids it was written with are kept.
 */
function withNodeIds(filter: unknown): unknown {
	const next = freeIds("f", new Set(givenIds(filter)));
	const read = (node: unknown): unknown => {
		if (!isObject(node)) return node;
		const named = "id" in node ? node : { id: next(), ...node };
		return withUnder(named, read);
	};
	return read(filter);
}

/** A list's entries, each that had no id given the one `idOf` its place. Anything else is as it came. */
const withIds = (entries: unknown, idOf: (i: number) => string): unknown =>
	Array.isArray(entries)
		? entries.map((entry: unknown, i) =>
				isObject(entry) && !("id" in entry) ? { id: idOf(i), ...entry } : entry,
			)
		: entries;

const idsOf = (list: unknown): string[] =>
	Array.isArray(list)
		? list.flatMap((e: unknown) => (isObject(e) && typeof e["id"] === "string" ? [e["id"]] : []))
		: [];

/** Explicit names win, then unclaimed positions. Only displaced entries need a new name. */
export function entryIds(raw: Loose): Loose {
	const taken = new Set(LISTS.flatMap(([list]) => idsOf(raw[list])));
	const named: Loose = {};
	for (const [list, letter] of LISTS) {
		if (!(list in raw)) continue;
		const entries = raw[list];
		const place = (i: number) => `${letter}${i + 1}`;
		const reserved = new Set(taken);
		if (Array.isArray(entries))
			entries.forEach((entry: unknown, i) => {
				if (isObject(entry) && !("id" in entry)) reserved.add(place(i));
			});
		const next = freeIds(letter, reserved);
		named[list] = withIds(entries, (i) => (taken.has(place(i)) ? next() : place(i)));
	}
	return named;
}

function orderIds(raw: Loose): Loose {
	const order = raw["order"];
	return Array.isArray(order) ? { order: withIds(order, freeIds("o", new Set(idsOf(order)))) } : {};
}

/** The query's filters, its own and each measure's, with an id on every node. */
function filterIds(raw: Loose): Loose {
	const measures = raw["measures"];
	return {
		...("filters" in raw ? { filters: withNodeIds(raw["filters"]) } : {}),
		...(Array.isArray(measures)
			? {
					measures: measures.map((m: unknown) =>
						isObject(m) && "filter" in m ? { ...m, filter: withNodeIds(m["filter"]) } : m,
					),
				}
			: {}),
	};
}

/**
 * A stored query as it was written, with what it left out filled in: its kind, each entry's id
 * (its position's), each order entry's and each filter node's (the first free one), and a
 * filter given as a list read as all of its conditions. A query that left nothing out is
 * returned equal to itself; anything that is not a query's shape is returned as it came, for
 * the schema to refuse.
 */
export function writtenQuery(raw: unknown): unknown {
	if (!isObject(raw)) return raw;
	const listed = listedFilters(raw);
	const named = { kind: "aggregate", ...listed, ...entryIds(listed), ...orderIds(listed) };
	return { ...named, ...filterIds(named) };
}
