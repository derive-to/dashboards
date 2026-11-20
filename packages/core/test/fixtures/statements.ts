import type { PGlite } from "@electric-sql/pglite";
import { session } from "../../conformance/pglite";
import { runQuery } from "../../src/engine/index";
import { defineModel, type ReadSession, type WireQuery } from "../../src/index";
import type { DataRow } from "../../src/oracle/index";

/** The model, rows and queries `engine-statements.test.ts` pins the statements of. */
export const model = defineModel({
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
				amount: {
					kind: "sum",
					of: "amount",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
				avgScore: { kind: "avg", of: "score", numeric: "float", merge: "none" },
				people: { kind: "count", distinct: "person", merge: "none" },
			},
			dimensions: {
				team: { kind: "string", column: "team", collation: "ci" },
				status: { kind: "string", column: "status", collation: "binary" },
				at: { kind: "time", column: "at", storage: "text_parseable" },
			},
		},
	},
});

const LINES = [
	["a", "o1", "Red", "open", "1.50", 1, "u1", "2026-11-01T03:30:00Z"],
	["b", "o1", "red", "done", "2.00", 2, "u2", "2026-11-01T06:30:00Z"],
	["c", "o1", "Blue", "open", "4.25", 4, "u1", "2026-11-03T12:00:00+01:00"],
	["d", "o2", "Blue", "open", "NaN", 8, "u3", "2026-11-02T00:00:00Z"],
	["e", "o2", "Blue", "done", "1.00", 8, "u3", "nonsense"],
	["f", "o2", "Blue", "late", "2.00", 8, "u3", "2026-11-04T00:00:00Z"],
] as const;

// [id, org, team, status, amount, score, person, at]: a text time, one of them not a time.
export const rows: DataRow[] = LINES.map(
	([id, org_id, team, status, amount, score, person, at]) => ({
		id,
		org_id,
		team,
		status,
		amount,
		score,
		person,
		at,
	}),
);

export const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
export const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
export const NOW = new Date("2026-11-11T00:00:00Z");

/** Runs a query on `db` as a viewer of `org`: its answer, statements, and each one's reads of the fact. */
/** What only the statement that counts unread time values tests. */
const UNREAD_TEST = "IS NOT NULL AND NOT COALESCE(";

export async function statements(db: PGlite, query: WireQuery, org = "o1") {
	const texts: string[] = [];
	const inner = session(db);
	const s: ReadSession = {
		run: (statement) => {
			texts.push(statement.text);
			return inner.run(statement);
		},
	};
	const input = {
		model,
		query,
		principal: { ...principal, viewer: { ...principal.viewer, tenant: { org } } },
		now: NOW,
		calendar,
	};
	const answer = (await runQuery(input, s)).answer;
	// The count of time values that do not read (`sqlUnread`) is its own statement, apart
	// from the levels these pin: `unread` counts them.
	const unread = texts.filter((t) => t.includes(UNREAD_TEST)).length;
	const levels = texts.filter((t) => !t.includes(UNREAD_TEST));
	// Each statement's reads of the fact's relation, past its definition in WITH.
	const reads = levels.map((t) => t.split('FROM "v_line"').length - 1);
	return { answer, reads, texts: levels, unread };
}

export const q = (measures: string[], more: Partial<WireQuery> = {}): WireQuery => ({
	kind: "aggregate",
	source: "line",
	measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
	...more,
});
export const byTeam = { dimensions: [{ id: "d1" as const, member: "line.team" }] };
export const byStatus = { dimensions: [{ id: "d1" as const, member: "line.status" }] };
export const AT = {
	dimension: "line.at",
	range: { from: "2026-10-31T00:00:00Z", to: "2026-11-05T00:00:00Z" },
};
export const DAYS = { ...AT, grain: "day" as const };

/** A model of one tenant: no tenant keys, every source shared, a `timestamptz` time. */
export const single = defineModel({
	version: 1,
	sources: {
		event: {
			table: "event",
			in: "main",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				kind: { kind: "string", column: "kind", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});

/** The lines as events, each status its kind: those with a time. */
export const events: DataRow[] = LINES.flatMap(([id, , , kind, , , , at]) =>
	at === "nonsense" ? [] : [{ id, kind, at }],
);
