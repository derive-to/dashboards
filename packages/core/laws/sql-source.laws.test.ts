import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, runQuery } from "../src/engine/index";
import type { Model, SourceDef } from "../src/index";
import { validateModel } from "../src/index";
import { evaluate, OracleError } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, locks, principal, query } from "./engine-queries";

/**
 * A source of the host's own sql answers as a table holding exactly the rows the sql selects
 * would: everything the source declares (tenant, policy, joins, locks, members) still applies
 * on top. The oracle gets those rows; the engine reads the same database through the sql.
 */

const NOW = new Date(Date.UTC(2026, 10, 11));
const KEPT = (row: Record<string, unknown>) => row["status"] !== "failed";

/** The job source read through sql instead of its table: a plain SELECT, and one behind WITH. */
function throughSql(sql: string): Model {
	const { table: _table, schema: _schema, ...job } = deriveModel.sources["job"] as SourceDef;
	return { ...deriveModel, sources: { ...deriveModel.sources, job: { ...job, sql } } };
}
const MODELS = [
	throughSql(`SELECT * FROM job WHERE status <> 'failed'`),
	throughSql(`WITH kept AS (SELECT * FROM job WHERE status <> 'failed') SELECT * FROM kept;`),
];
const DATA = { ...DERIVE_ROWS, job: (DERIVE_ROWS["job"] ?? []).filter((row) => KEPT(row)) };

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(deriveModel, DERIVE_ROWS);
});
afterAll(() => db.close());

type Input = Parameters<typeof evaluate>[0];

function rounded(value: unknown): unknown {
	if (typeof value === "number" && !Number.isInteger(value)) return Number(value.toPrecision(9));
	if (Array.isArray(value)) return value.map((v) => rounded(v));
	if (value !== null && typeof value === "object")
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
	return value;
}

function oracle(input: Input) {
	try {
		const { columns: _columns, ...answer } = evaluate({ ...input, data: DATA });
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

async function engine(input: Input) {
	try {
		return (await runQuery(input, session(db))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

describe("a source of the host's own sql", () => {
	it("is a valid model", () => {
		for (const model of MODELS) expect(validateModel(model)).toEqual([]);
	});

	it("answers as a table of the rows its sql selects, under the same access, on generated queries", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom(...MODELS),
				query,
				principal,
				locks,
				calendar,
				async (model, q, p, l, c) => {
					const input: Input = {
						model,
						data: DERIVE_ROWS,
						query: q,
						principal: p,
						locks: l,
						now: NOW,
						calendar: c,
					};
					expect(rounded(await engine(input))).toEqual(rounded(oracle(input)));
				},
			),
			{ numRuns: 200 },
		);
	}, 60_000);

	it("is refused when it is not one query, or comes with a table", () => {
		const codes = (sql: string, extra: { table?: string } = {}) => {
			const { table: _table, schema: _schema, ...job } = deriveModel.sources["job"] as SourceDef;
			// A source that gives both is what the types refuse; the check must refuse it too.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an invalid source on purpose
			const both = { ...job, sql, ...extra } as SourceDef;
			const sources = { ...deriveModel.sources, job: both };
			return validateModel({ ...deriveModel, sources }).map((i) => i.code);
		};
		expect(codes("DELETE FROM job")).toContain("SQL_NOT_A_QUERY");
		expect(codes("SELECT 1; DROP TABLE job")).toContain("SQL_NOT_A_QUERY");
		expect(codes("SELECT * FROM job WHERE org_id = $1")).toContain("SQL_NOT_A_QUERY");
		expect(codes("SELECT * FROM job", { table: "job" })).toContain("TABLE_AND_SQL");
	});

	it("is refused when a source with no query names an empty table", () => {
		const job = { ...deriveModel.sources.job, table: "" };
		const sources = { ...deriveModel.sources, job };
		const issues = validateModel({ ...deriveModel, sources });
		expect(issues).toContainEqual(expect.objectContaining({ code: "TABLE_EMPTY" }));
	});
});
