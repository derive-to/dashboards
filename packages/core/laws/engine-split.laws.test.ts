import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, type Reader, readQuery, sqlReader } from "../src/engine/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, locks, principal, query } from "./engine-queries";
import { counting, splitQueries } from "./split-queries";

/**
 * A segmented query whose dimension keeps Other reads its kept rows and Other's in one
 * statement per level (`engine/sql-split.ts`), in the period asked and in its comparison
 * period. These draw queries that always split (two or three dimensions, any one of them cut
 * with Other, no limit of the query's own): the answer equals the oracle's, and under a row
 * cap, which the oracle has none of, the answer of the reads made apart. `engine-ci.laws`
 * draws them on text that differs by case.
 */
const NOW = new Date(Date.UTC(2026, 10, 11));

const split = splitQueries(query);
/** Wider cuts and small caps, so the kept rows can crowd Other's out of the rows read. */
const capped = splitQueries(query, 3);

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

/** The SQL reader without the split or paired periods: every query's levels read apart. */
const apart = (db: PGlite, s = session(db)): Reader => {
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

describe("a split read of the kept rows and Other's", () => {
	let db: PGlite;
	beforeAll(async () => {
		db = await fixtureDatabase(deriveModel, DERIVE_ROWS);
	});
	afterAll(() => db.close());

	it("equals the oracle", async () => {
		await fc.assert(
			fc.asyncProperty(split, principal, locks, calendar, async (q, p, l, c) => {
				const input = { model: deriveModel, data: DERIVE_ROWS, query: q, principal: p };
				const full = { ...input, locks: l, now: NOW, calendar: c };
				expect(await engine(full, sqlReader(session(db)))).toEqual(rounded(oracle(full)));
			}),
			{ numRuns: 200 },
		);
	}, 60_000);

	it("serves Other's levels from the kept query's statements, in either period", async () => {
		await fc.assert(
			fc.asyncProperty(split, principal, calendar, async (q, p, c) => {
				const input = { model: deriveModel, data: DERIVE_ROWS, query: q, principal: p };
				const full = { ...input, now: NOW, calendar: c };
				const together = counting(db);
				const separate = counting(db);
				const answer = await engine(full, sqlReader(together.session));
				await engine(full, apart(db, separate.session));
				// Each statement of the kept rows reads Other's too: with Other's rows, fewer run. A
				// formula of the earlier period reads its groups by key, and read apart, the narrowed
				// earlier period can be that same statement again, which runs once.
				const folded = answer !== null && typeof answer === "object" && "segmentOther" in answer;
				const previous = JSON.stringify(q.calc ?? []).includes('"of":"previous"');
				const fewer = folded && !previous ? 1 : 0;
				expect(together.count() + fewer).toBeLessThanOrEqual(separate.count());
			}),
			{ numRuns: 200 },
		);
	}, 60_000);

	it("equals the reads made apart under any row cap", async () => {
		const cap = fc.integer({ min: 1, max: 4 });
		await fc.assert(
			fc.asyncProperty(capped, principal, calendar, cap, async (q, p, c, maxRows) => {
				const input = { model: deriveModel, data: DERIVE_ROWS, query: q, principal: p };
				const full = { ...input, now: NOW, calendar: c, maxRows };
				expect(await engine(full, sqlReader(session(db)))).toEqual(await engine(full, apart(db)));
			}),
			{ numRuns: 200 },
		);
	}, 60_000);
});
