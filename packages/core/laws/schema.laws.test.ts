import { describe, expect, it } from "vitest";
import { CASES } from "../conformance/cases";
import { ZONE_CASES } from "../conformance/cases-zones";
import { NULL_OPS } from "../src/query/filter";
import type { FormulaNode, WireQuery } from "../src/query/types";
import { agentQuerySchema, mapQueryReferences } from "../src/schema/agent-query";
import { parseWireQuery } from "../src/schema/query";

describe("the query schema", () => {
	it("remaps only references, preserving editing ids, member names and filter values", () => {
		const source = {
			source: "job",
			measures: [{ id: "amount", measure: "job.cost", label: "amount" }],
			dimensions: [{ member: "job.status", rankBy: { by: "amount", dir: "desc" } }],
			filters: { member: "job.status", op: "equals", values: ["amount"] },
			calc: [
				{
					id: "tax",
					formula: { op: "*", args: [{ ref: "amount" }, { lit: 0.1 }] },
					readsAs: "amount",
				},
			],
			order: [{ id: "amount", by: "amount", dir: "asc" }],
		};
		const before = structuredClone(source);
		expect(mapQueryReferences(source, (name) => (name === "amount" ? "net" : name))).toEqual({
			...before,
			dimensions: [{ member: "job.status", rankBy: { by: "net", dir: "desc" } }],
			calc: [
				{ id: "tax", formula: { op: "*", args: [{ ref: "net" }, { lit: 0.1 }] }, readsAs: "net" },
			],
			order: [{ id: "amount", by: "net", dir: "asc" }],
		});
		expect(source).toEqual(before);
	});

	it("accepts every conformance query unchanged", () => {
		for (const c of [...CASES, ...ZONE_CASES]) {
			expect(parseWireQuery(c.query)).toEqual({ ok: true, query: c.query });
		}
	});

	it("refuses what a client should never send, saying where", () => {
		const base = {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
		};
		const refused: [unknown, (string | number)[]][] = [
			[{ ...base, measures: [] }, ["measures"]],
			[{ ...base, limt: 5 }, ["limt"]],
			[{ ...base, measures: [{ id: "x1", measure: "job.count" }] }, ["measures", 0, "id"]],
			[{ ...base, filters: { member: "job.status", op: "like", values: ["a"] } }, ["filters"]],
			[
				{
					...base,
					time: { dimension: "job.createdAt", range: { from: "yesterday", to: "2026-01-01" } },
				},
				["time", "range", "from"],
			],
			[
				{
					...base,
					time: { dimension: "job.createdAt", range: { last: 7, unit: "day" }, whole: true },
				},
				["time", "whole"],
			],
			[{ ...base, limit: -1 }, ["limit"]],
			[
				{
					...base,
					dimensions: [
						{ id: "d1", member: "job.status" },
						{ id: "d1", member: "job.kind" },
					],
				},
				["dimensions", 1, "id"],
			],
		];
		for (const [input, path] of refused) {
			expect(parseWireQuery(input)).toMatchObject({
				ok: false,
				issues: [expect.objectContaining({ code: "QUERY_INVALID", path })],
			});
		}
	});

	it("refuses ids that are not positions", () => {
		const query = {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m0", measure: "job.count" }],
			dimensions: [{ id: "d0", member: "job.status" }],
		} as const;
		expect(parseWireQuery(query)).toMatchObject({
			ok: false,
			// oxlint-disable-next-line typescript/no-unsafe-assignment -- an asymmetric matcher is typed any by Vitest
			issues: expect.arrayContaining([expect.objectContaining({ path: ["measures", 0, "id"] })]),
		});
	});
});

/** A query as an agent writes it: no `kind`, each id renamed (`m1` to `revenue_m1`) with every reference following, or left out. */
function asAgent(query: WireQuery, drop: boolean): unknown {
	const ref = (r: string) => (drop ? r : `revenue_${r}`);
	const id = (given: string) => (drop ? {} : { id: ref(given) });
	const formula = (node: FormulaNode): unknown => {
		if ("ref" in node) return { ...node, ref: ref(node.ref) };
		return "args" in node ? { ...node, args: node.args.map(formula) } : node;
	};
	const { kind: _kind, measures, dimensions, calc, order, ...rest } = query;
	return {
		...rest,
		measures: measures.map(({ id: given, ...m }) => ({ ...m, ...id(given) })),
		...(dimensions && {
			dimensions: dimensions.map(({ id: given, rankBy, ...d }) => ({
				...d,
				...id(given),
				...(rankBy && { rankBy: { ...rankBy, by: ref(rankBy.by) } }),
			})),
		}),
		...(calc && {
			calc: calc.map(({ id: given, formula: f, ...c }) => ({
				...c,
				...id(given),
				formula: formula(f),
			})),
		}),
		...(order && { order: order.map((o) => ({ ...o, by: ref(o.by) })) }),
	};
}

describe("an agent's question", () => {
	// An agent's tool takes any ids, or none, and renumbers them by position with every reference
	// following: the question is the query it means, held to every rule a query has.
	it("is the same query with any ids, or none, as with positions", () => {
		const queries = [...CASES, ...ZONE_CASES].map((c) => c.query);
		const asked = (drop: boolean) =>
			queries.map((query) => agentQuerySchema.safeParse(asAgent(query, drop)).data);
		expect(asked(false)).toEqual(queries);
		expect(asked(true)).toEqual(queries);
	});

	it.each([
		["rate", "rows", "target"],
		["m2", "m1", "c2"],
	])("reads a figure in the terms of %s after renumbering", (rate, rows, target) => {
		const query = agentQuerySchema.parse({
			source: "job",
			measures: [m(rate), m(rows)],
			calc: [
				{ id: target, formula: { lit: 0.6 }, readsAs: rate },
				{ id: "limit", formula: { lit: 0.8 }, readsAs: target },
			],
		});
		expect(query.calc?.map((c) => c.readsAs)).toEqual(["m1", "c1"]);
	});

	// Two entries given one id leave a reference to it ambiguous: refused at both, never guessed.
	it.each([
		[
			"two measures",
			{ measures: [m("x"), m("x")] },
			[
				["measures", 0, "id"],
				["measures", 1, "id"],
			],
		],
		[
			"a measure and a dimension",
			{ measures: [m("x")], dimensions: [{ id: "x", member: "job.status" }] },
			[
				["measures", 0, "id"],
				["dimensions", 0, "id"],
			],
		],
		[
			"a measure and a calculation",
			{ measures: [m("x")], calc: [{ id: "x", formula: { lit: 1 } }] },
			[
				["measures", 0, "id"],
				["calc", 0, "id"],
			],
		],
	])("is refused when %s have one id, at each", (_name, lists, paths) => {
		const parsed = agentQuerySchema.safeParse({ source: "job", ...lists, order: [order("x")] });
		expect(parsed.success).toBe(false);
		const twice = parsed.error?.issues.filter((i) => i.message.includes('"x" is the id of'));
		expect(twice?.map((i) => i.path)).toEqual(paths);
	});

	it("names a missing id in a formula, a rank and an order, by its path, with the ids there are", () => {
		const parsed = agentQuerySchema.safeParse({
			source: "job",
			measures: [m("a"), m("b")],
			dimensions: [{ id: "s", member: "job.status", rankBy: { by: "zz", dir: "desc" } }],
			calc: [{ id: "c", formula: { op: "+", args: [{ ref: "a" }, { ref: "nope" }] } }],
			order: [order("profit")],
		});
		expect(parsed.error?.issues.map((i) => [i.path, i.message])).toEqual([
			[
				["dimensions", 0, "rankBy", "by"],
				'"zz" is not the id of an entry of this question. The ids are "a", "b", "s", "c".',
			],
			[
				["calc", 0, "formula", "args", 1, "ref"],
				'"nope" is not the id of an entry of this question. The ids are "a", "b", "s", "c".',
			],
			[
				["order", 0, "by"],
				'"profit" is not the id of an entry of this question. The ids are "a", "b", "s", "c".',
			],
		]);
	});

	// A list of conditions has one reading, all of them, so the question is the one that says so.
	it("reads a filter given as a list as all of its conditions, on the question and on a measure", () => {
		const open = { member: "job.status", op: "equals", values: ["open"] };
		const late = { member: "job.status", op: "notEquals", values: ["done"] };
		const asked = (filter: unknown) =>
			agentQuerySchema.safeParse({
				source: "job",
				measures: [{ measure: "job.count", filter }],
				filters: filter,
			});
		expect(asked([open, late]).data).toEqual(asked({ all: [open, late] }).data);
		expect(asked([open, late]).success).toBe(true);
		// Only a filter itself: a list inside one is still refused, where it stands.
		expect(asked({ not: [open] }).error?.issues[0]?.path).toEqual(["measures", 0, "filter"]);
	});

	// "Is set" reads no values. Every other query from outside may leave them out; so may this one.
	it.each(NULL_OPS)('gives "%s" with no values the empty list it reads', (op) => {
		const asked = (test: object) =>
			agentQuerySchema.safeParse({
				source: "job",
				measures: [m("a")],
				filters: [{ member: "job.status", op, ...test }],
			});
		expect(asked({}).success).toBe(true);
		expect(asked({}).data).toEqual(asked({ values: [] }).data);
	});
});

const m = (id: string) => ({ id, measure: "job.count" });
const order = (by: string) => ({ by, dir: "desc" });
