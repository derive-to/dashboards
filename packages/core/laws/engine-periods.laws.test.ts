import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, type Reader, readQuery, sqlReader } from "../src/engine/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, principal, query } from "./engine-queries";
import { counting } from "./split-queries";

/**
 * A query that compares periods reads both in one statement per level (`engine/sql-paired.ts`),
 * each row grouped first by its period. These draw queries that compare, with or without a
 * grain: the answer equals the oracle's, and under any row cap, which the oracle has none of,
 * the answer of the periods read apart, in no more statements.
 */
const NOW = new Date(Date.UTC(2026, 10, 11));

const compared = fc
	.record({
		q: query,
		compare: fc.constantFrom("previous_period" as const, "previous_year" as const),
		grain: fc.boolean(),
	})
	.map(({ q, compare, grain }) => {
		const range = q.time?.range ?? { last: 2, unit: "week" as const, includeCurrent: true };
		const { grain: drawn, ...rest } = q.time ?? { dimension: "job.createdAt", range };
		const time = { ...rest, dimension: "job.createdAt", range, compare };
		return { ...q, time: grain && drawn !== undefined ? { ...time, grain: drawn } : time };
	});

function rounded(value: unknown): unknown {
	if (typeof value === "number" && !Number.isInteger(value)) return Number(value.toPrecision(9));
	if (Array.isArray(value)) return value.map((v) => rounded(v));
	if (value !== null && typeof value === "object")
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
	return value;
}

function oracle(input: OracleInput) {
	try {
		const { columns: _columns, ...answer } = evaluate(input);
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

async function engine(input: OracleInput & { maxRows?: number }, reader: Reader) {
	try {
		return rounded((await readQuery(input, reader)).answer);
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

/** The SQL reader without paired periods: each period's levels read apart. */
const apart = (s: ReturnType<typeof session>): Reader => {
	const reader = sqlReader(s);
	return {
		open: (input, plan) => {
			const store = reader.open(input, plan);
			return {
				reads: (q, at) => store.reads(q, at),
				sources: () => store.sources(),
				records: (ask) => store.records(ask),
				keptBySets: (q) => {
					const kept = store.keptBySets?.(q);
					if (kept === undefined) throw new Error("The SQL store ranks by grouping sets.");
					return kept;
				},
			};
		},
	};
};

describe("both periods of a query in one statement per level", () => {
	let db: PGlite;
	beforeAll(async () => {
		db = await fixtureDatabase(deriveModel, DERIVE_ROWS);
	});
	afterAll(() => db.close());

	it("equals the oracle", async () => {
		await fc.assert(
			fc.asyncProperty(compared, principal, calendar, async (q, p, c) => {
				const input = { model: deriveModel, data: DERIVE_ROWS, query: q, principal: p };
				const full = { ...input, now: NOW, calendar: c };
				expect(await engine(full, sqlReader(session(db)))).toEqual(rounded(oracle(full)));
			}),
			{ numRuns: 200 },
		);
	}, 60_000);

	it("equals the periods read apart under any row cap, in no more statements", async () => {
		const cap = fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined });
		await fc.assert(
			fc.asyncProperty(compared, principal, calendar, cap, async (q, p, c, maxRows) => {
				const input = { model: deriveModel, data: DERIVE_ROWS, query: q, principal: p };
				const full = {
					...input,
					now: NOW,
					calendar: c,
					...(maxRows === undefined ? {} : { maxRows }),
				};
				const [together, separate] = [counting(db), counting(db)];
				const paired = await engine(full, sqlReader(together.session));
				expect(paired).toEqual(await engine(full, apart(separate.session)));
				expect(together.count()).toBeLessThanOrEqual(separate.count());
			}),
			{ numRuns: 200 },
		);
	}, 60_000);
});
