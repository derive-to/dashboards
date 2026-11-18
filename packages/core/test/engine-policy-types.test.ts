import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import { defineModel, type Viewer } from "../src/index";
import { type DataRow, evaluate } from "../src/oracle/index";

/**
 * A row policy over an integer column. Viewer values are text (`viewer.id` is "7"), as they are
 * in an app whose users have serial ids: the policy matches the column's text form, as a tenant
 * column does, instead of refusing to compare an integer with text.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {
		mine: { rules: [{ allow: { column: "owner_id", op: "equals", viewer: "id" } }] },
		myTeams: { rules: [{ allow: { column: "team_id", op: "in", viewer: "attributes.teams" } }] },
		notMine: { rules: [{ allow: { column: "owner_id", op: "notEquals", viewer: "id" } }] },
	},
	sources: {
		log: {
			table: "log",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "mine",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {},
		},
		teamLog: {
			table: "team_log",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "myTeams",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {},
		},
		othersLog: {
			table: "others_log",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "notMine",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {},
		},
	},
});

// Owner 7 has 3 rows, owner 70 has 2, owner 8 has 1, and one row has no owner; teams 1 and 2.
const rows: DataRow[] = [
	{ id: "a", org_id: "o1", owner_id: 7, team_id: 1 },
	{ id: "b", org_id: "o1", owner_id: 7, team_id: 1 },
	{ id: "c", org_id: "o1", owner_id: 7, team_id: 2 },
	{ id: "d", org_id: "o1", owner_id: 70, team_id: 2 },
	{ id: "e", org_id: "o1", owner_id: 70, team_id: 2 },
	{ id: "f", org_id: "o1", owner_id: 8, team_id: 3 },
	{ id: "g", org_id: "o1", owner_id: null, team_id: 3 },
];

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { log: rows, teamLog: rows, othersLog: rows });
});
afterAll(() => db.close());

const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
/** The count the engine gives this viewer, checked against the oracle's on the same rows. */
async function count(source: string, viewer: Viewer): Promise<unknown> {
	const input = {
		model,
		query: {
			kind: "aggregate" as const,
			source,
			measures: [{ id: "m1" as const, measure: `${source}.count` }],
		},
		principal: { channel: "user" as const, viewer },
		now: new Date("2026-11-11T00:00:00Z"),
		calendar,
	};
	const { answer } = await runQuery(input, session(db));
	const oracle = evaluate({ ...input, data: { log: rows, teamLog: rows, othersLog: rows } });
	expect(answer.rows).toEqual(oracle.rows);
	return answer.rows[0]?.[0];
}

describe("a row policy over an integer column, with the viewer's text values", () => {
	it("matches the viewer's own rows by the column's text form", async () => {
		expect(await count("log", { id: "7", tenant: { org: "o1" } })).toEqual({ t: "int", v: "3" });
		expect(await count("log", { id: "70", tenant: { org: "o1" } })).toEqual({ t: "int", v: "2" });
	});

	it("never reads a value the integer type would read more loosely as the same", async () => {
		expect(await count("log", { id: "07", tenant: { org: "o1" } })).toEqual({ t: "int", v: "0" });
		expect(await count("log", { id: "7.0", tenant: { org: "o1" } })).toEqual({ t: "int", v: "0" });
	});

	it("matches a list of the viewer's values", async () => {
		const viewer = { id: "u", tenant: { org: "o1" }, attributes: { teams: ["1", "2"] } };
		expect(await count("teamLog", viewer)).toEqual({ t: "int", v: "5" });
	});

	it("keeps a negated test exactly NOT of its positive: a row with no owner is not the viewer's", async () => {
		// Owners 70, 70 and 8, and the row with no owner (docs/concepts.md, Filters).
		expect(await count("othersLog", { id: "7", tenant: { org: "o1" } })).toEqual({
			t: "int",
			v: "4",
		});
	});
});
