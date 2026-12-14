import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { readRecords, sqlReader } from "../src/engine/index";
import { defineModel, type WireQuery } from "../src/index";

const db = new PGlite();
const storage = {
	timestamp: { zone: "America/Los_Angeles", ambiguous: "earlier", nonexistent: "shift_forward" },
} as const;
const source = {
	table: "visits",
	in: "main",
	key: ["wall"],
	policy: "all",
	time: "wall",
	dimensions: {
		wall: { kind: "time", column: "wall", storage },
		at: { kind: "time", column: "at", storage: "timestamptz" },
	},
	measures: { count: { kind: "count", merge: "sum" } },
} as const;
const query: WireQuery = {
	source: "visits",
	kind: "aggregate",
	measures: [{ id: "m1", measure: "visits.count" }],
};

function pageOf(mode?: "member", filters?: WireQuery["filters"]) {
	const records = { columns: ["wall", "at"], ...(mode === undefined ? {} : { time: mode }) };
	const model = defineModel({ version: 1, sources: { visits: { ...source, records } } });
	return readRecords(
		{
			model,
			query: filters ? { ...query, filters } : query,
			now: new Date(0),
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
			principal: { channel: "user", viewer: { id: "editor" } },
		},
		{ limit: 10 },
		sqlReader(session(db)),
	);
}

beforeAll(async () => {
	await db.exec(`CREATE TABLE visits(wall timestamp PRIMARY KEY, at timestamptz);
		INSERT INTO visits VALUES ('2026-03-08 02:15:00.123456','2026-03-08 10:15:00.123456Z'),
		('2026-03-08 03:15:00.123456','2026-03-08 10:15:00.123457Z'),
		('2026-11-01 01:15','2026-11-01 08:15Z')`);
});
afterAll(() => db.close());

it("a record time read as its member filters back to that row even when instants coincide", async () => {
	const instants = await pageOf();
	const members = await pageOf("member");
	expect(members.keys).toEqual(instants.keys);
	expect(new Set(instants.rows.map((row) => row[0])).size).toBe(2);
	expect(new Set(members.rows.map((row) => row[0])).size).toBe(3);
	const results = await Promise.all(
		members.rows.flatMap((row) =>
			row.map(async (value, index) => {
				const member = members.columns[index];
				if (member === undefined || typeof value !== "string")
					throw new Error("Expected a time value.");
				const page = await pageOf("member", { member, op: "equals", values: [value] });
				return page.rows.length === 1 && page.rows[0]?.[0] === row[0];
			}),
		),
	);
	expect(results).toEqual(Array.from({ length: 6 }, () => true));
});
