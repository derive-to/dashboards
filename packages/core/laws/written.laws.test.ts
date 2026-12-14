import { describe, expect, it } from "vitest";
import { CASES } from "../conformance/cases";
import { ZONE_CASES } from "../conformance/cases-zones";
import type { StoredFilter } from "../src/query/filter";
import { toWire } from "../src/query/to-wire";
import type { StoredQuery, WireQuery } from "../src/query/types";
import { writtenQuery } from "../src/query/written";
import { agentQuerySchema, parseCommands, storedQuerySchema } from "../src/schema/index";

/**
 * A widget's query as it may be written. A stored query has an id on every entry, order entry
 * and filter node; whoever writes one may leave them out, with its kind, and they are filled in
 * as it is read. The laws: the question asked is the one written; what was written is kept;
 * and an id filled in is never one the query already has.
 */

const QUERIES: readonly WireQuery[] = [...CASES, ...ZONE_CASES].map((c) => c.query);

const read = (written: unknown): StoredQuery => storedQuerySchema.parse(written);

/** A question with nothing but what it asks: no kind, and no id on any entry. */
function bare(query: WireQuery): unknown {
	const { kind: _kind, measures, dimensions, calc, ...rest } = query;
	const noId = <T extends { id: string }>({ id: _id, ...entry }: T) => entry;
	return {
		...rest,
		measures: measures.map((m) => noId(m)),
		...(dimensions && { dimensions: dimensions.map((d) => noId(d)) }),
		...(calc && { calc: calc.map((c) => noId(c)) }),
	};
}

/** A stored filter with each node's id rewritten by `rename`, which is given the node's place in reading order. */
function renamed(filter: StoredFilter, rename: (id: string, place: number) => string | undefined) {
	let place = 0;
	const at = (node: StoredFilter): unknown => {
		const id = rename(node.id, place++);
		const { id: _id, ...rest } = node;
		const own = id === undefined ? {} : { id };
		if ("all" in node) return { ...own, all: node.all.map(at) };
		if ("any" in node) return { ...own, any: node.any.map(at) };
		if ("not" in node) return { ...own, not: at(node.not) };
		if ("some" in node) return { ...own, some: { ...node.some, where: at(node.some.where) } };
		if ("none" in node) return { ...own, none: { ...node.none, where: at(node.none.where) } };
		return { ...own, ...rest };
	};
	return at(filter);
}

/** Every node id of a stored filter, in reading order. */
function nodeIds(filter: StoredFilter | undefined): string[] {
	if (filter === undefined) return [];
	const under =
		"all" in filter
			? filter.all
			: "any" in filter
				? filter.any
				: "not" in filter
					? [filter.not]
					: "some" in filter
						? [filter.some.where]
						: "none" in filter
							? [filter.none.where]
							: [];
	return [filter.id, ...under.flatMap((node) => nodeIds(node))];
}

/** Each filter of a stored query: its own, then each measure's. */
const filtersOf = (query: StoredQuery): StoredFilter[] =>
	[query.filters, ...query.measures.map((m) => m.filter)].filter((f) => f !== undefined);

/** A stored query with every filter rewritten by `each`. */
function withFilters(query: StoredQuery, each: (filter: StoredFilter) => unknown): unknown {
	return {
		...query,
		...(query.filters && { filters: each(query.filters) }),
		measures: query.measures.map((m) => (m.filter ? { ...m, filter: each(m.filter) } : m)),
	};
}

describe("a widget's query as it may be written", () => {
	// The schema of a stored query reads a question as it is asked of `/query/run`, and with its
	// kind and every id left out, as the stored query that asks exactly that.
	it("asks the question it was written as, with its ids or with none", () => {
		const asked = (write: (query: WireQuery) => unknown) =>
			QUERIES.map((query) => toWire(read(write(query))).wire);
		expect(QUERIES.length).toBeGreaterThan(50);
		expect(asked((query) => query)).toEqual(QUERIES);
		expect(asked(bare)).toEqual(QUERIES);
	});

	// A filter as a list of conditions is all of them, on the query and on a measure.
	it("reads a filter given as a list as all of its conditions", () => {
		const leaf = { member: "job.status", op: "equals", values: ["open"] };
		const other = { member: "job.amount", op: "gt", values: [10] };
		const written = (filters: unknown, filter: unknown) =>
			read({ source: "job", measures: [{ measure: "job.count", filter }], filters });
		expect(written([leaf, other], [other])).toEqual(
			written({ all: [leaf, other] }, { all: [other] }),
		);
		expect(toWire(written([leaf, other], [other])).wire).toMatchObject({
			filters: { all: [leaf, other] },
			measures: [{ filter: { all: [other] } }],
		});
	});

	// Whoever wrote ids meant them: a query with all of its ids is stored exactly as written.
	it("keeps a query that left nothing out exactly as it was written", () => {
		const whole = QUERIES.map((query) => {
			const stored = read(query);
			const own = withFilters(stored, (f) => renamed(f, (id) => `node-${id}`));
			return {
				...(own as StoredQuery),
				order: stored.order?.map((o) => ({ ...o, id: `by-${o.id}` })),
			};
		}).map((query) => JSON.parse(JSON.stringify(query)) as unknown);
		expect(whole.map((query) => read(query))).toEqual(whole);
		expect(whole.map((query) => writtenQuery(query))).toEqual(whole);
	});

	// Reading what was read changes nothing: the ids filled in are the query's from then on.
	it("reads a query it has read as the same query", () => {
		const once = QUERIES.map((query) => read(bare(query)));
		expect(once.map((query) => read(query))).toEqual(once);
	});

	// A node may be written with an id that is one this reading would have given another (f1 on
	// the last node): the one filled in is the next free, so no two nodes of a filter share one.
	it("fills in no id the filter already has, and keeps each one written, on every node", () => {
		const filtered = QUERIES.map((query) => read(query)).filter((q) => filtersOf(q).length > 0);
		expect(filtered.length).toBeGreaterThan(20);
		for (const keep of [0, 1, 2]) {
			for (const stored of filtered) {
				// Every third node keeps an id, numbered against the reading order so it collides.
				const total = Math.max(...filtersOf(stored).map((f) => nodeIds(f).length));
				const given = (place: number) => `f${String(total - place)}`;
				const written = withFilters(stored, (f) =>
					renamed(f, (_id, place) => (place % 3 === keep ? given(place) : undefined)),
				);
				const again = read(written);
				for (const filter of filtersOf(again)) {
					const ids = nodeIds(filter);
					const kept = ids.map((_id, place) => place).filter((place) => place % 3 === keep);
					expect(new Set(ids).size).toBe(ids.length);
					expect(kept.map((place) => ids[place])).toEqual(kept.map((place) => given(place)));
				}
				expect(toWire(again).wire).toEqual(toWire(stored).wire);
			}
		}
	});

	it.each([
		[
			["m2", undefined],
			["m2", "m1"],
		],
		[
			[undefined, undefined, "m1"],
			["m3", "m2", "m1"],
		],
		[
			["m3", "b", undefined],
			["m3", "b", "m1"],
		],
	])("keeps supplied ids and unoccupied positions when naming %j", (names, ids) => {
		const question = {
			source: "job",
			measures: names.map((id) => ({ ...(id === undefined ? {} : { id }), measure: "job.count" })),
			dimensions: [{ member: "job.status", limit: 1, rankBy: { by: ids[1], dir: "desc" } }],
			calc: [{ formula: { op: "/", args: [{ ref: ids[0] }, { ref: ids[1] }] }, readsAs: ids[1] }],
			order: [{ by: ids[1], dir: "asc" }],
		};
		const stored = read(question);
		expect(stored.measures.map((m) => m.id)).toEqual(ids);
		expect(writtenQuery(stored)).toEqual(stored);
		const wire = agentQuerySchema.parse(question);
		expect(wire).toEqual(toWire(stored).wire);
		expect(wire.calc?.[0]).toMatchObject({
			formula: { args: [{ ref: "m1" }, { ref: "m2" }] },
			readsAs: "m2",
		});
		expect(wire.order?.[0]?.by).toBe("m2");
		expect(wire.dimensions?.[0]?.rankBy?.by).toBe("m2");
	});

	it("fills in no id an order entry already has", () => {
		const by = (id?: string) => ({ ...(id === undefined ? {} : { id }), by: "m1", dir: "desc" });
		const stored = read({
			source: "job",
			measures: [{ measure: "job.count" }],
			order: [by(), by("o1"), by(), by("o3")],
		});
		expect(stored.order?.map((o) => o.id)).toEqual(["o2", "o1", "o4", "o3"]);
	});

	// What has more than one meaning is still refused where it is: nothing is guessed.
	it.each([
		["a list of conditions inside not", { filters: { not: [] } }, ["filters"]],
		[
			"an order entry that names no entry",
			{ order: [{ id: "m1", dir: "desc" }] },
			["order", 0, "by"],
		],
		["an order entry with no direction", { order: [{ by: "m1" }] }, ["order", 0, "dir"]],
		[
			"an id that is not text",
			{ measures: [{ id: 1, measure: "job.count" }] },
			["measures", 0, "id"],
		],
	])("refuses %s, at its path", (_name, part, path) => {
		const parsed = storedQuerySchema.safeParse({
			source: "job",
			measures: [{ measure: "job.count" }],
			...part,
		});
		expect(parsed.success).toBe(false);
		expect(parsed.error?.issues.map((i) => i.path)).toContainEqual(path);
	});

	// The one schema a draft's command, a document and a data page's widget are checked by.
	it("is how a command's widget and its query are read", () => {
		const query = { source: "job", measures: [{ measure: "job.count" }], filters: [] };
		const stored = read(query);
		const parsed = parseCommands([
			{
				commandId: "a",
				type: "widget.add",
				tab: "main",
				id: "w1",
				at: { x: 0, y: 0, w: 4, h: 3 },
				widget: { kind: "number", title: "Jobs", queries: { main: query } },
			},
			{ commandId: "b", type: "widget.setQuery", id: "w1", name: "main", query },
		]);
		expect(parsed).toMatchObject({
			ok: true,
			commands: [{ widget: { queries: { main: stored } } }, { query: stored }],
		});
		expect(stored).toEqual({
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
			filters: { id: "f1", all: [] },
		});
	});
});
