import type { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import { runQuery } from "../src/engine/index";
import { EngineError } from "../src/error/refusal";
import { Temporal } from "../src/time/temporal";
import { deriveModel } from "../test/fixtures/derive-model";
import { CASES, type ConformanceCase, OWNER } from "./cases";
import { ZONE_CASES } from "./cases-zones";
import { DERIVE_ROWS } from "./derive-rows";
import { fixtureDatabase, session } from "./pglite";

const NOW = new Date(Date.UTC(2026, 10, 11));
const UTC = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

const databases = new Map<object, Promise<PGlite>>();
function databaseFor(c: ConformanceCase): Promise<PGlite> {
	const model = c.fixture?.model ?? deriveModel;
	const data = c.fixture?.data ?? DERIVE_ROWS;
	const found = databases.get(data);
	if (found !== undefined) return found;
	const created = fixtureDatabase(model, data);
	databases.set(data, created);
	return created;
}

afterAll(async () => {
	const open = await Promise.all(databases.values());
	await Promise.all(open.map((db) => db.close()));
});

/** Floats are equal within a relative 1e-9, as the plan allows; everything else exactly. */
function rounded(value: unknown): unknown {
	if (typeof value === "number" && !Number.isInteger(value)) return Number(value.toPrecision(9));
	if (Array.isArray(value)) return value.map((v) => rounded(v));
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
	}
	return value;
}

async function run(c: ConformanceCase) {
	const db = await databaseFor(c);
	try {
		const answer = await runQuery(
			{
				model: c.fixture?.model ?? deriveModel,
				query: c.query,
				principal: c.principal ?? OWNER,
				...(c.locks === undefined ? {} : { locks: c.locks }),
				now: c.now === undefined ? NOW : Temporal.Instant.from(c.now),
				calendar: c.calendar ?? UTC,
			},
			session(db),
		);
		return answer.answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

describe("Postgres on the conformance set", () => {
	it.each(CASES.map((c) => [c.name, c] as const))("%s", async (_name, c) => {
		expect(rounded(await run(c))).toEqual(rounded(c.expect));
	});
	it.each(ZONE_CASES.map((c) => [c.name, c] as const))("zones: %s", async (_name, c) => {
		expect(rounded(await run(c))).toEqual(rounded(c.expect));
	});
});
