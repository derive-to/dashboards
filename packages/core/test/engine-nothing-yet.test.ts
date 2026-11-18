import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import { defineModel, type Viewer } from "../src/index";
import { type DataRow, evaluate } from "../src/oracle/index";

/**
 * A person whose rule applies but whose list is empty (no websites yet) reads no rows, exactly
 * like a person with no access, but their tiles are empty answers, not "no access". A rule that
 * applies to no one, or a value the viewer does not have at all, stays no access.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {
		mySites: {
			rules: [
				{ when: { roles: ["banned"] }, allow: "none" },
				{ allow: { column: "site_id", op: "in", viewer: "attributes.sites" } },
			],
		},
	},
	sources: {
		visits: {
			table: "visits",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "mySites",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {},
		},
	},
});

const rows: DataRow[] = [
	{ id: "a", org_id: "o1", site_id: "s1" },
	{ id: "b", org_id: "o1", site_id: "s1" },
	{ id: "c", org_id: "o1", site_id: "s2" },
];

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { visits: rows });
});
afterAll(() => db.close());

/** The engine's answer for this viewer, checked against the oracle's on the same rows. */
async function answer(viewer: Viewer) {
	const input = {
		model,
		query: {
			kind: "aggregate" as const,
			source: "visits",
			measures: [{ id: "m1" as const, measure: "visits.count" }],
		},
		principal: { channel: "user" as const, viewer },
		now: new Date("2026-11-11T00:00:00Z"),
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const,
	};
	const ran = (await runQuery(input, session(db))).answer;
	const oracle = evaluate({ ...input, data: { visits: rows } });
	expect(ran.rows).toEqual(oracle.rows);
	expect(ran.unreadable).toBe(oracle.unreadable);
	return ran;
}

const person = (
	attributes?: Record<string, readonly string[]>,
	roles?: string[],
): Viewer => ({
	id: "u1",
	tenant: { org: "o1" },
	...(attributes === undefined ? {} : { attributes }),
	...(roles === undefined ? {} : { roles }),
});

describe("a person with nothing yet", () => {
	it("reads their own sites", async () => {
		const ran = await answer(person({ sites: ["s1"] }));
		expect(ran.unreadable).toBeUndefined();
		expect(ran.rows[0]?.[0]).toEqual({ t: "int", v: "2" });
	});

	it("with an empty list reads no rows, and is not refused", async () => {
		const ran = await answer(person({ sites: [] }));
		expect(ran.unreadable).toBeUndefined();
		expect(ran.rows[0]?.[0]).toEqual({ t: "int", v: "0" });
	});

	it("without the value at all, or under a rule that allows none, is no access", async () => {
		expect((await answer(person())).unreadable).toBe(true);
		expect((await answer(person({ sites: ["s1"] }, ["banned"]))).unreadable).toBe(true);
	});
});
