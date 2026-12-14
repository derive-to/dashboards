import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, provideQuery, runQuery } from "../src/engine/index";
import type { WireQuery } from "../src/index";
import { evaluate, OracleError } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { customAnswer } from "./custom-engine";
import { calendar, locks, principal, query } from "./engine-queries";
import { oracleProvider } from "./oracle-provider";

const NOW = new Date(Date.UTC(2026, 10, 11));

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(deriveModel, DERIVE_ROWS);
});
afterAll(() => db.close());

function rounded(value: unknown): unknown {
	if (typeof value === "number" && !Number.isInteger(value)) return Number(value.toPrecision(9));
	if (Array.isArray(value)) return value.map((v) => rounded(v));
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
	}
	return value;
}

function oracle(input: Parameters<typeof evaluate>[0]) {
	try {
		const { columns: _columns, ...answer } = evaluate(input);
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

async function engine(input: Parameters<typeof evaluate>[0]) {
	try {
		return (await runQuery(input, session(db))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

describe("Postgres equals the oracle", () => {
	it("on generated queries, principals, locks and calendars", async () => {
		await fc.assert(
			fc.asyncProperty(query, principal, locks, calendar, async (q, p, l, c) => {
				const input = {
					model: deriveModel,
					data: DERIVE_ROWS,
					query: q,
					principal: p,
					locks: l,
					now: NOW,
					calendar: c,
				};
				expect(rounded(await engine(input))).toEqual(rounded(oracle(input)));
			}),
			{ numRuns: 300 },
		);
	}, 60_000);
});

function providerFor(ranked: WireQuery) {
	const input = {
		model: deriveModel,
		data: DERIVE_ROWS,
		query: ranked,
		now: NOW,
		principal: { channel: "user", viewer: { id: "u1", tenant: { org: "o1" }, roles: ["owner"] } },
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	} as const;
	const context = { signal: new AbortController().signal, deadline: Infinity };
	const provider = oracleProvider(input);
	return { input, context, provider };
}

it("omits a remainder when the provider cannot show every kept key", async () => {
	const ranked: WireQuery = {
		kind: "aggregate",
		source: "job",
		measures: [{ id: "m1", measure: "job.count" }],
		dimensions: [
			{ id: "d1", member: "job.status" },
			{ id: "d2", member: "job.kind" },
		],
		order: [
			{ by: "d1", dir: "asc" },
			{ by: "d2", dir: "asc" },
		],
		time: {
			dimension: "job.createdAt",
			range: { from: "2026-11-02", to: "2026-11-04" },
			compare: "previous_period",
		},
		limit: 2,
		other: true,
		total: true,
		calc: [{ id: "c1", formula: { ref: "m1", of: "previous" } }],
	};
	const { input, context, provider } = providerFor(ranked);
	const all = await provideQuery(input, provider, context);
	expect(all.answer.other).toEqual([
		[
			{ t: "int", v: "1" },
			{ t: "int", v: "0" },
		],
	]);
	const capped = { ...input, maxRows: 1 };
	const cut = await provideQuery(capped, provider, context);
	expect(cut.answer.truncated).toBe(true);
	expect(cut.answer).toEqual(await engine(capped));
	expect(cut.answer.other).toBeUndefined();
});

it("keeps a remainder when the row cap cuts buckets rather than the ranked keys", async () => {
	const ranked: WireQuery = {
		kind: "aggregate",
		source: "job",
		measures: [{ id: "m1", measure: "job.count" }],
		dimensions: [{ id: "d1", member: "job.status" }],
		order: [{ by: "m1", dir: "desc" }],
		time: {
			dimension: "job.createdAt",
			range: { from: "2026-11-01", to: "2026-11-07" },
			grain: "day",
		},
		limit: 1,
		other: true,
		total: true,
	};
	const { input, context, provider } = providerFor(ranked);
	const capped = { ...input, maxRows: 1 };
	const cut = await provideQuery(capped, provider, context);
	expect(cut.answer.truncated).toBe(true);
	expect(cut.answer).toEqual(await engine(capped));
	expect(cut.answer.other).toBeDefined();
});

it("reports a cap hit only in the remainder of an hourly breakdown", async () => {
	const { input, context, provider } = providerFor({
		kind: "aggregate",
		source: "job",
		measures: [{ id: "m1", measure: "job.count" }],
		dimensions: [
			{ id: "d1", member: "job.kind", limit: 1, other: true, rankBy: { by: "m1", dir: "asc" } },
		],
		time: {
			dimension: "job.createdAt",
			range: { from: "2026-11-01", to: "2026-11-05" },
			grain: "hour",
		},
		total: true,
	});
	const full = await provideQuery(input, provider, context);
	expect(full.answer.segmentOther).toHaveLength(3);
	expect(full.answer.truncated).toBeUndefined();
	const capped = { ...input, maxRows: 2 };
	const cut = await provideQuery(capped, provider, context);
	expect(cut.answer.rows).toHaveLength(1);
	expect(cut.answer.segmentOther).toHaveLength(2);
	expect(cut.answer).toEqual(await engine(capped));
	expect(cut.answer.truncated).toBe(true);
});

const status = { id: "d1", member: "job.status" } as const;
const kind = { id: "d2", member: "job.kind", limit: 1 } as const;
const empty = [{ t: "int", v: "0" }, null];
const firstJob = [{ t: "int", v: "1" }, 30_000_000];

it.each([
	{ from: "01", dir: "desc", dimensions: [status], other: empty, total: empty },
	{ from: "02", dir: "desc", dimensions: [status], other: firstJob, total: firstJob },
	{ from: "02", dir: "asc", dimensions: [status], other: empty, total: firstJob },
	{
		from: "03",
		dir: "desc",
		dimensions: [status, kind],
		other: empty,
		total: [{ t: "int", v: "1" }, 60_000_000],
	},
] as const)(
	"reads the previous population of each aggregate on Nov $from, status $dir",
	async ({ from, dir, dimensions, other, total }) => {
		const byStatus: WireQuery = {
			kind: "aggregate",
			source: "job",
			measures: [
				{ id: "m1", measure: "job.count" },
				{ id: "m2", measure: "job.durationP50" },
			],
			dimensions,
			order: [{ by: "d1", dir }],
			time: {
				dimension: "job.createdAt",
				range: { from: `2026-11-${from}`, to: "2026-11-04" },
				compare: "previous_period",
			},
			limit: 1,
			other: true,
			total: true,
			calc: [
				{ id: "c1", formula: { ref: "m1", of: "previous" } },
				{ id: "c2", formula: { ref: "m2", of: "previous" } },
			],
		};
		const input = {
			model: deriveModel,
			data: DERIVE_ROWS,
			query: byStatus,
			now: NOW,
			principal: { channel: "user", viewer: { id: "u1", tenant: { org: "o1" }, roles: ["owner"] } },
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		} as const;
		const { columns: _columns, ...expected } = evaluate(input);
		expect(expected.other?.[0]?.slice(-2)).toEqual(other);
		expect(expected.totals?.[0]?.slice(-2)).toEqual(total);
		const context = { signal: new AbortController().signal, deadline: Infinity };
		const provider = await provideQuery(input, oracleProvider(input), context);
		expect(await engine(input)).toEqual(expected);
		expect(await customAnswer(input)).toEqual(expected);
		expect(provider.answer).toEqual(expected);
	},
);
