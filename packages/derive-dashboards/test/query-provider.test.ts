import type {
	Model,
	ProviderRead,
	ProviderRecords,
	ProviderRecordsRead,
} from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards, queryProvider } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * A host's own query engine behind a connection: one call per query, every level in its
 * answer, the same result as the database gives, and a receipt that says who answered.
 */
const byStatus = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
	calc: [{ id: "c1", formula: { op: "/", args: [{ ref: "m1" }, { ref: "m1", of: "total" }] } }],
	order: [{ by: "m1", dir: "desc" }],
	limit: 1,
	other: true,
	total: true,
};

/** The fixture's model, its task count taking a `threshold` and the task source a `region`. */
function withParams(model: Model): Model {
	const task = model.sources.task;
	if (task === undefined) throw new Error("The fixture has no task source.");
	const count = task.measures.count;
	if (count === undefined) throw new Error("The fixture's task source has no count.");
	return {
		...model,
		sources: {
			...model.sources,
			task: {
				...task,
				params: { region: "string" },
				measures: { ...task.measures, count: { ...count, params: { threshold: "number" } } },
			},
		},
	};
}

/** A handler whose one connection is a provider answering `levels`; each request is kept. */
function providerDash(
	levels: (request: ProviderRead) => object,
	records?: (request: ProviderRecordsRead) => ProviderRecords,
	other?: false,
) {
	const asked: ProviderRead[] = [];
	const options = fixtureOptions().options;
	const dash = deriveDashboards({
		...options,
		model: withParams(options.model),
		connections: {
			main: queryProvider({
				answer: (request) => {
					asked.push(request);
					// The test answers levels by hand; the library checks their shape.
					// oxlint-disable-next-line typescript/no-unsafe-type-assertion
					return Promise.resolve(levels(request) as { rows: [] });
				},
				...(records === undefined ? {} : { records: (r) => Promise.resolve(records(r)) }),
				...(other === undefined ? {} : { other }),
			}),
		},
	});
	return { dash, asked };
}

describe("a query provider", () => {
	it("answers as the database does, in one call, its calcs worked out by the library", async () => {
		const { dash, asked } = providerDash(() => ({
			rows: [["done", 2]],
			totals: [[3]],
			other: [[1]],
		}));
		const [provided, sql] = await Promise.all([
			call("/query/run", "admin", { query: byStatus }, { handler: dash.handler }),
			call("/query/run", "admin", { query: byStatus }),
		]);
		expect(provided.status).toBe(200);
		expect(provided.body.rows).toEqual(sql.body.rows);
		expect(asked).toHaveLength(1);
		expect(asked[0]?.wants).toEqual({ totals: true, whole: false, other: true });
		expect(asked[0]?.principal).toMatchObject({ channel: "user" });
	});

	it("asks a provider without Other for one group past the limit, and says the answer is cut", async () => {
		const { dash, asked } = providerDash(
			() => ({
				rows: [
					["done", 2],
					["open", 1],
				],
				totals: [[3]],
			}),
			undefined,
			false,
		);
		const answer = await call(
			"/query/run",
			"admin",
			{ query: byStatus },
			{ handler: dash.handler },
		);
		expect(answer.status).toBe(200);
		expect(asked[0]?.wants.other).toBe(false);
		expect(asked[0]?.query).toMatchObject({ limit: 2 });
		expect(asked[0]?.query.other).toBeUndefined();
		expect(answer.body).toMatchObject({
			status: "truncated",
			rows: [expect.arrayContaining(["done"]), expect.arrayContaining([{ mark: "all" }])],
		});
	});

	it("asks a provider without Other for a group's top values alone, its own Other left out", async () => {
		const { dash, asked } = providerDash(
			() => ({ rows: [["done", 2]], totals: [[3]] }),
			undefined,
			false,
		);
		const answer = await call(
			"/query/run",
			"admin",
			{
				query: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "m1", measure: "task.count" }],
					dimensions: [{ id: "d1", member: "task.status", limit: 1, other: true }],
					total: true,
				},
			},
			{ handler: dash.handler },
		);
		expect(answer.status).toBe(200);
		expect(asked[0]?.wants.other).toBe(false);
		expect(asked[0]?.query.dimensions?.[0]).toMatchObject({ member: "task.status", limit: 1 });
		expect(asked[0]?.query.dimensions?.[0]?.other).toBeUndefined();
	});

	it("ranks the groups by a calculation itself, the provider asked for every group", async () => {
		// A Breakdown's size of change: "open" went 1 to 100 (99), "done" 1,000 to 200 (800).
		const { dash, asked } = providerDash(
			() => ({
				rows: [
					["open", 100],
					["done", 200],
					["late", 5],
				],
				compare: {
					rows: [
						["open", 1],
						["done", 1000],
						["late", 4],
					],
				},
			}),
			undefined,
			false,
		);
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
			time: {
				dimension: "task.createdAt",
				range: { from: "2026-11-01T00:00:00Z", to: "2026-11-04T00:00:00Z" },
				compare: "previous_period",
			},
			calc: [
				{
					id: "c1",
					formula: {
						op: "abs",
						args: [{ op: "-", args: [{ ref: "m1" }, { ref: "m1", of: "previous" }] }],
					},
				},
			],
			order: [{ by: "c1", dir: "desc" }],
			limit: 2,
			other: true,
		};
		const answer = await call("/query/run", "admin", { query }, { handler: dash.handler });
		expect(answer.status).toBe(200);
		expect(asked).toHaveLength(1);
		expect(asked[0]?.query.order).toBeUndefined();
		expect(asked[0]?.query.limit).toBeUndefined();
		expect(asked[0]?.wants.other).toBe(false);
		expect(answer.body).toMatchObject({ status: "truncated" });
		const rows = JSON.stringify(answer.body.rows);
		expect(rows.indexOf('"done"')).toBeLessThan(rows.indexOf('"open"'));
		expect(rows).not.toContain('"late"');
	});

	it("refuses to rank a dimension's own top values by a calculation, never ranking them by another", async () => {
		const { dash, asked } = providerDash(() => ({ rows: [] }));
		const answer = await call(
			"/query/run",
			"admin",
			{
				query: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "m1", measure: "task.count" }],
					dimensions: [
						{ id: "d1", member: "task.status", limit: 1, rankBy: { by: "c1", dir: "desc" } },
					],
					calc: [{ id: "c1", formula: { op: "-", args: [{ ref: "m1" }, { ref: "m1" }] } }],
				},
			},
			{ handler: dash.handler },
		);
		expect(answer.body).toMatchObject({ error: { code: "PROVIDER_UNSUPPORTED" } });
		expect(asked).toHaveLength(0);
	});

	it("says in the meta that a provider without Other answers none, and one with it says nothing", async () => {
		const { dash } = providerDash(() => ({ rows: [] }), undefined, false);
		const without = await call("/meta", "admin", undefined, { handler: dash.handler });
		expect(without.body).toMatchObject({
			sources: expect.arrayContaining([expect.objectContaining({ name: "task", other: false })]),
		});
		const { dash: able } = providerDash(() => ({ rows: [] }));
		const withOther = await call("/meta", "admin", undefined, { handler: able.handler });
		expect(withOther.status).toBe(200);
		expect(JSON.stringify(withOther.body)).not.toContain('"other":false');
	});

	it("says a field has more values when the host's engine cut its list before the search", async () => {
		const { dash } = providerDash(() => ({ rows: [], truncated: true }));
		const cut = await call(
			"/meta/values",
			"admin",
			{ member: "task.status", search: "rare" },
			{ handler: dash.handler },
		);
		expect(cut.status).toBe(200);
		expect(cut.body).toMatchObject({ values: [], more: true });
		const { dash: whole } = providerDash(() => ({ rows: [] }));
		const all = await call(
			"/meta/values",
			"admin",
			{ member: "task.status", search: "rare" },
			{ handler: whole.handler },
		);
		expect(all.body).toMatchObject({ values: [], more: false });
	});

	it("says in the receipt that the host's engine answered", async () => {
		const { dash } = providerDash(() => ({ rows: [["done", 2]], totals: [[3]], other: [[1]] }));
		const answer = await call(
			"/query/run",
			"admin",
			{ query: byStatus },
			{ handler: dash.handler },
		);
		expect(answer.body.receipt).toMatchObject({ provider: "provider", trust: "external" });
	});

	it("refuses an answer that lacks a level the request asked for, naming it", async () => {
		const { dash } = providerDash(() => ({ rows: [["done", 2]] }));
		const answer = await call(
			"/query/run",
			"admin",
			{ query: byStatus },
			{ handler: dash.handler },
		);
		expect(answer.body).toMatchObject({ error: { code: "ANSWER_INVALID" } });
	});

	it("refuses a query its provider failed on as that query's own failure, naming the source", async () => {
		const { dash } = providerDash(() => {
			throw new Error("connection reset");
		});
		const answer = await call(
			"/query/run",
			"admin",
			{ query: byStatus },
			{ handler: dash.handler },
		);
		expect(answer.body).toMatchObject({ error: { code: "PROVIDER_FAILED" } });
		expect(JSON.stringify(answer.body)).not.toContain("connection reset");
	});

	it("hands a query's parameters to the provider, checked against the model", async () => {
		const { dash, asked } = providerDash(() => ({ rows: [[5]] }));
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count", params: { threshold: 30 } }],
			params: { region: "eu" },
		};
		const ok = await call("/query/run", "admin", { query }, { handler: dash.handler });
		expect(ok.status).toBe(200);
		expect(asked[0]?.query.measures[0]?.params).toEqual({ threshold: 30 });
		expect(asked[0]?.query.params).toEqual({ region: "eu" });
		const wrong = {
			...query,
			measures: [{ id: "m1", measure: "task.count", params: { limit: 3 } }],
		};
		const refused = await call("/query/run", "admin", { query: wrong }, { handler: dash.handler });
		expect(refused.body).toMatchObject({ error: { code: "QUERY_INVALID" } });
		const typed = { ...query, params: { region: 3 } };
		const mistyped = await call("/query/run", "admin", { query: typed }, { handler: dash.handler });
		expect(mistyped.body).toMatchObject({ error: { code: "QUERY_INVALID" } });
	});

	it("passes a dimension's own limit to the provider, which applies it", async () => {
		const { dash, asked } = providerDash(() => ({ rows: [["done", 2]] }));
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [
				{ id: "d1", member: "task.status", limit: 1, rankBy: { by: "m1", dir: "desc" } },
			],
		};
		const answer = await call("/query/run", "admin", { query }, { handler: dash.handler });
		expect(answer.status).toBe(200);
		expect(answer.body.rows).toEqual([["done", { t: "int", v: "2" }]]);
		expect(asked[0]?.query.dimensions?.[0]).toMatchObject({ limit: 1 });
	});

	it("never asks a provider without Other for a dimension's own, and shows its top values", async () => {
		const { dash, asked } = providerDash(() => ({ rows: [["done", 2]] }), undefined, false);
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status", limit: 1, other: true }],
		};
		const answer = await call("/query/run", "admin", { query }, { handler: dash.handler });
		expect(answer.status).toBe(200);
		expect(answer.body.rows).toEqual([["done", { t: "int", v: "2" }]]);
		expect(asked[0]?.query.dimensions?.[0]).toEqual({ id: "d1", member: "task.status", limit: 1 });
	});

	it("says in the meta that a source answers no Other, so a builder offers none", async () => {
		const without = providerDash(() => ({ rows: [] }), undefined, false);
		const meta = await call("/meta", "admin", undefined, { handler: without.dash.handler });
		expect(JSON.stringify(meta.body.sources)).toContain('"other":false');
		const usual = providerDash(() => ({ rows: [] }));
		const plain = await call("/meta", "admin", undefined, { handler: usual.dash.handler });
		expect(JSON.stringify(plain.body.sources)).not.toContain('"other"');
	});

	it("reads the rows behind an answer through the provider's records", async () => {
		const pages: ProviderRecordsRead[] = [];
		const { dash } = providerDash(
			() => ({ rows: [] }),
			(request) => {
				pages.push(request);
				return { rows: [request.columns.map(() => null)], next: "page-2" };
			},
		);
		const answer = await call(
			"/query/records",
			"admin",
			{ query: { ...byStatus, calc: undefined, order: undefined }, limit: 5 },
			{ handler: dash.handler },
		);
		expect(answer.status).toBe(200);
		expect(pages).toHaveLength(1);
		expect(pages[0]?.limit).toBe(5);
		expect(answer.body.rows).toHaveLength(1);
	});

	it("is not asked the rows behind an answer when it serves none", async () => {
		const { dash, asked } = providerDash(() => ({ rows: [] }));
		const answer = await call(
			"/query/records",
			"admin",
			{ query: { ...byStatus, calc: undefined, order: undefined }, limit: 5 },
			{ handler: dash.handler },
		);
		expect(answer.body).toMatchObject({ error: { code: "RECORDS_UNAVAILABLE" } });
		expect(asked).toHaveLength(0);
	});
});
