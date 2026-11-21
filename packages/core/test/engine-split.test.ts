import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { readQuery, sqlReader } from "../src/engine/index";
import type { Reader } from "../src/engine/reader";
import { defineModel, type ReadSession, type WireQuery } from "../src/index";
import { type DataRow, evaluate } from "../src/oracle/index";

/**
 * A segmented query's kept rows and Other's, read in one statement per level, equal to the
 * oracle. Under a row cap they equal the reads made apart (`engine-split.laws`, `engine-ci.laws`).
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		line: {
			table: "line",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: {
				count: { kind: "count", merge: "sum" },
				people: { kind: "count", distinct: "person", merge: "none" },
			},
			dimensions: {
				team: { kind: "string", column: "team", collation: "ci" },
				status: { kind: "string", column: "status", collation: "binary" },
				day: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});

const TEAMS = ["Red", "red", "Blue", "Green", "Gold", "Teal", null];
const STATUSES = ["open", "done", "late", "held", "gone", "new", null];
const rows: DataRow[] = TEAMS.flatMap((team, t) =>
	STATUSES.flatMap((status, s) =>
		Array.from({ length: ((t * 3 + s * 5) % 4) + (s === 0 ? 3 : 0) }, (_v, j) => ({
			id: `${t}-${s}-${j}`,
			org_id: "o1",
			team,
			status,
			person: `p${(t + j) % 3}`,
			at: `2026-11-0${(j % 3) + 1}T12:00:00Z`,
		})),
	),
);

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { line: rows });
});
afterAll(() => db.close());

const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const NOW = new Date("2026-11-11T00:00:00Z");

function counted(): { reader: Reader; texts: string[] } {
	const texts: string[] = [];
	const inner = session(db);
	const s: ReadSession = {
		run: (statement) => {
			texts.push(statement.text);
			return inner.run(statement);
		},
	};
	return { reader: sqlReader(s), texts };
}

const query = (measure: string, limit: number, more: Partial<WireQuery> = {}): WireQuery => ({
	kind: "aggregate",
	source: "line",
	measures: [{ id: "m1", measure }],
	dimensions: [
		{ id: "d1", member: "line.status", limit, other: true },
		{ id: "d2", member: "line.team" },
	],
	...more,
});

const input = (q: WireQuery) => ({
	model,
	query: q,
	principal,
	now: NOW,
	calendar,
});

const DAYS = {
	time: {
		dimension: "line.day",
		grain: "day" as const,
		range: { from: "2026-11-01T00:00:00Z", to: "2026-11-04T00:00:00Z" },
	},
};

describe("a split read of the kept rows and Other's", () => {
	it.each([
		["a count, keys without case in two steps", query("line.count", 2), 1],
		["a distinct count, through the fold join", query("line.people", 3), 1],
		[
			"by day: the rows by day with their groups",
			query("line.count", 2, { ...DAYS, fill: "zero" }),
			1,
		],
	])(
		"reads them in one statement per level and equals the oracle: %s",
		async (_name, q, levels) => {
			const { reader, texts } = counted();
			const { answer } = await readQuery(input(q), reader);
			const { columns: _columns, ...expected } = evaluate({ ...input(q), data: { line: rows } });
			expect(answer).toEqual(expected);
			expect(answer.segmentOther?.length).toBeGreaterThan(0);
			// The ranking, then each level of the kept rows and Other's once.
			expect(texts).toHaveLength(1 + levels);
		},
	);
});
