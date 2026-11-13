import { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { EngineError, foldFunctionSql, runQuery } from "../src/engine/index";
import { type BoundFilter, defineModel, type WireQuery } from "../src/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";

/**
 * A filter on a time dimension compares its text form. When the column has a time type of its
 * own (date, timestamptz, timestamp), equality on a literal in that type's output form is also
 * asked of the column in its own type, so an index on it answers; the answer is the oracle's
 * whatever the literal (another shape, out of range, an impossible date), since the text test
 * stays.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		ev: {
			table: "ev",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				kind: { kind: "string", column: "kind", collation: "binary" },
				day: { kind: "time", column: "day", storage: "date" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
				wall: {
					kind: "time",
					column: "wall",
					storage: {
						timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "shift_forward" },
					},
				},
			},
		},
	},
});

// Rows hold each value in the text form Postgres writes it in (TimeZone UTC, DateStyle ISO).
const DAYS = ["2026-11-05", "2026-11-06", "0044-03-15"];
const ATS = ["2026-11-05 10:00:00+00", "2026-11-05 10:00:00.5+00", "2026-11-06 00:00:00+00"];
const WALLS = ["2026-11-05 10:00:00", "2026-11-05 10:00:00.25", "2026-11-06 23:59:59"];

/** Literals: the values, the same instants written otherwise, and text no row ever holds. */
const LITERALS: Record<string, readonly string[]> = {
	"ev.day": [...DAYS, "2026-11-5", "2026-02-30", "0000-01-01", "2026-11-05 00:00:00", "x"],
	"ev.at": [
		...ATS,
		"2026-11-05T10:00:00Z",
		"2026-11-05 10:00:00+00:00",
		"2026-11-05 05:00:00-05",
		"2026-11-05 10:00:00.500000+00",
		"2026-11-05 24:00:00+00",
		"2026-11-05 10:00:00+16",
	],
	"ev.wall": [...WALLS, "2026-11-05T10:00:00", "2026-11-05 10:00:00.250", "2026-13-01 00:00:00"],
};

const leaf: fc.Arbitrary<BoundFilter> = fc.constantFrom(...Object.keys(LITERALS)).chain((member) =>
	fc.record({
		member: fc.constant(member),
		op: fc.constantFrom("equals", "notEquals", "in", "notIn", "gte", "lte"),
		values: fc.array(fc.constantFrom(...(LITERALS[member] ?? [])), {
			minLength: 1,
			maxLength: 3,
		}),
	}),
);

const rowsOf = fc.array(
	fc.record({
		kind: fc.constantFrom("a", "b"),
		day: fc.constantFrom<string | null>(...DAYS, null),
		at: fc.constantFrom<string | null>(...ATS, null),
		wall: fc.constantFrom<string | null>(...WALLS, null),
	}),
	{ maxLength: 10 },
);

const queryOf = (filters: BoundFilter): WireQuery => ({
	kind: "aggregate",
	source: "ev",
	measures: [{ id: "m1", measure: "ev.count" }],
	dimensions: [{ id: "d1", member: "ev.kind" }],
	filters,
});

const NOW = new Date(Date.UTC(2026, 10, 11));
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };

function oracle(input: OracleInput) {
	try {
		const { columns: _columns, ...answer } = evaluate(input);
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

async function engine(db: PGlite, input: OracleInput) {
	try {
		return (await runQuery(input, session(db))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

let db: PGlite;
beforeAll(async () => {
	db = new PGlite();
	await db.exec(foldFunctionSql());
	await db.exec(`SET TimeZone = 'UTC'; SET DateStyle = 'ISO, MDY';
		CREATE TABLE ev (id text PRIMARY KEY, org_id text, kind text, day date, at timestamptz, wall timestamp);
		CREATE INDEX ev_day ON ev (day); CREATE INDEX ev_at ON ev (at); CREATE INDEX ev_wall ON ev (wall);`);
});
afterAll(() => db.close());

/** The plans of every statement a query runs, as one text. */
async function plansOf(query: WireQuery): Promise<string> {
	const statements: { text: string; params: readonly unknown[] }[] = [];
	const recording = {
		run: (statement: { text: string; params: readonly unknown[] }) => {
			statements.push(statement);
			return session(db).run(statement);
		},
	};
	await runQuery({ model, query, principal, now: NOW, calendar }, recording);
	const plans = await Promise.all(
		statements.map((s) => db.query<{ "QUERY PLAN": string }>(`EXPLAIN ${s.text}`, [...s.params])),
	);
	return plans.flatMap((p) => p.rows.map((r) => r["QUERY PLAN"])).join("\n");
}

describe("A filter on a time dimension stored in a time type", () => {
	it("is answered by an index on the column, for equality", async () => {
		await db.exec("SET enable_seqscan = off");
		for (const [member, values] of Object.entries(LITERALS)) {
			// oxlint-disable-next-line no-await-in-loop -- one member at a time
			const plans = await plansOf(queryOf({ member, op: "in", values: values.slice(0, 2) }));
			expect(plans).toContain(`ev_${member.slice(3)}`);
		}
		await db.exec("RESET enable_seqscan");
	});

	it("matches the rows the oracle reads, whatever the literal", async () => {
		await fc.assert(
			fc.asyncProperty(rowsOf, leaf, async (rows, filter) => {
				await db.exec("DELETE FROM ev");
				const data = rows.map((r, i) => ({ id: `e${i}`, org_id: "o1", ...r }));
				for (const r of data) {
					// oxlint-disable-next-line no-await-in-loop -- rows are few
					await db.query("INSERT INTO ev VALUES ($1, $2, $3, $4, $5, $6)", [
						r.id,
						r.org_id,
						r.kind,
						r.day,
						r.at,
						r.wall,
					]);
				}
				const input = {
					model,
					data: { ev: data },
					query: queryOf(filter),
					principal,
					now: NOW,
					calendar,
				};
				expect(await engine(db, input)).toEqual(oracle(input));
			}),
			{ numRuns: 200 },
		);
	}, 60_000);
});
