import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, type Reader, readQuery, sqlReader } from "../src/engine/index";
import type { ReadSession } from "../src/index";
import { type DataRow, evaluate, OracleError, type OracleInput } from "../src/oracle/index";
import { AGENTS, EXAMPLES, query, SOME_TASK, tasks } from "./engine-ci-domain";
import { ciModel as model } from "./engine-ci-model";
import { splitQueries } from "./split-queries";

/**
 * The engine equals the oracle on generated rows whose text differs by case, by accent and by
 * pattern characters (`engine-ci-domain`), grouped and filtered by members that compare
 * without case (each value folded once, through its distinct values; literals folded here) and
 * by code point; and on Other and totals of measures that add up (taken as the total less the
 * kept groups: count, exact sum and average, a ratio of them, sums that are null) and of
 * measures that do not (a distinct count, a float sum). Twice: with the database's own
 * collation, and with every text column under one that ignores case and accents, so a test
 * the engine means by code point (a tenant, a binary member, equals without COLLATE "C",
 * a substring) cannot lean on the collation.
 */
const NOW = new Date(Date.UTC(2026, 10, 11));
const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

const IGNORES_CASE_AND_ACCENTS = `
	CREATE COLLATION loose (provider = icu, locale = 'und@colStrength=primary', deterministic = false);
	ALTER TABLE task ALTER COLUMN org_id TYPE text COLLATE loose,
		ALTER COLUMN team TYPE text COLLATE loose, ALTER COLUMN status TYPE text COLLATE loose;
	ALTER TABLE agent ALTER COLUMN name TYPE text COLLATE loose;`;

async function database(loose: boolean): Promise<PGlite> {
	const db = await fixtureDatabase(model, { task: [{ id: "t0", ...SOME_TASK }], agent: AGENTS });
	if (loose) await db.exec(IGNORES_CASE_AND_ACCENTS);
	return db;
}

async function load(db: PGlite, rows: readonly DataRow[]): Promise<void> {
	await db.exec("DELETE FROM task");
	for (const [i, row] of rows.entries()) {
		const values = [row.org_id, row.team, row.status, row.agent_id, row.hours, row.score];
		// One statement per row keeps the parameter list short; rows are few.
		// oxlint-disable-next-line no-await-in-loop
		await db.query(
			"INSERT INTO task (id, org_id, team, status, agent_id, hours, score, person, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
			[`t${i}`, ...values, row.person, row.at],
		);
	}
}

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

/** The SQL reader without the split: every level read apart. */
const apart = (s: ReadSession): Reader => {
	const reader = sqlReader(s);
	return { open: (input, plan) => reader.open(input, plan) };
};

async function engine(
	db: PGlite,
	input: OracleInput & { maxRows?: number },
	reader: (s: ReadSession) => Reader = sqlReader,
) {
	try {
		return (await readQuery(input, reader(session(db)))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

describe.each([
	["the database's own collation", false],
	["text columns that ignore case and accents", true],
])("Postgres equals the oracle on text that differs by case, under %s", (_name, loose) => {
	let db: PGlite;
	beforeAll(async () => {
		db = await database(loose);
	});
	afterAll(() => db.close());

	it("grouped, filtered, cut with Other and totalled", async () => {
		await fc.assert(
			fc.asyncProperty(tasks, query, async (rows, q) => {
				const withIds = rows.map((r, i) => ({ id: `t${i}`, ...r }));
				await load(db, withIds);
				const data = { task: withIds, agent: AGENTS };
				const input = { model, data, query: q, principal, now: NOW, calendar };
				expect(rounded(await engine(db, input))).toEqual(rounded(oracle(input)));
			}),
			{ numRuns: 300, examples: EXAMPLES },
		);
	}, 120_000);

	// Under a row cap, which the oracle has none of, the one read equals the reads made apart: a
	// key without case and a distinct count through the fold join. These rows are too few for the
	// kept rows to crowd Other's out; `engine-split.test` reads that case under every cap.
	it("cut with Other, its kept rows and Other's in one read (`engine-split.laws`)", async () => {
		const split = splitQueries(query, 3);
		const cap = fc.integer({ min: 1, max: 4 });
		await fc.assert(
			fc.asyncProperty(tasks, split, cap, async (rows, q, maxRows) => {
				const withIds = rows.map((r, i) => ({ id: `t${i}`, ...r }));
				await load(db, withIds);
				const data = { task: withIds, agent: AGENTS };
				const input = { model, data, query: q, principal, now: NOW, calendar };
				expect(rounded(await engine(db, input))).toEqual(rounded(oracle(input)));
				const capped = { ...input, maxRows };
				expect(rounded(await engine(db, capped))).toEqual(rounded(await engine(db, capped, apart)));
			}),
			{ numRuns: 150 },
		);
	}, 120_000);
});
