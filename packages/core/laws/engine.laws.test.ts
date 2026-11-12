import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, runQuery } from "../src/engine/index";
import { evaluate, OracleError } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, locks, principal, query } from "./engine-queries";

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
