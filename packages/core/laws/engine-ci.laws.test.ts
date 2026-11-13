import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, runQuery } from "../src/engine/index";
import type { BoundFilter, WireQuery } from "../src/index";
import { type DataRow, evaluate, OracleError, type OracleInput } from "../src/oracle/index";
import { ciModel as model } from "./engine-ci-model";

/**
 * The engine equals the oracle on generated rows whose text differs by case in every way
 * Unicode folds (the Kelvin sign, long s, sharp s, final sigma, title-case digraphs, a dotted
 * capital I with no folding, text beyond the basic plane), grouped and filtered by members
 * that compare without case, own and through a join; and on Other and totals of additive
 * measures (count, exact sum, exact average, a ratio of them, sums that are null) and of
 * measures that are not (a distinct count, a float sum). The columns ignore case in the
 * database itself, so a test the engine means by code point cannot lean on the collation.
 */
const TEXT = [
	"Alpha",
	"alpha",
	"ALPHA",
	"Kelvin",
	"kelvin",
	"Straße",
	"STRAẞE",
	"ſtrasse",
	"σοφίας",
	"ΣΟΦΊΑΣ",
	"ǅungla",
	"ǆungla",
	"İstanbul",
	"istanbul",
	"東京",
	"\u{10400}x",
	"\u{10428}X",
	"",
] as const;
const text = fc.constantFrom<string | null>(...TEXT, null);
const NOW = new Date(Date.UTC(2026, 10, 11));
const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

const STATUS = ["open", "Open", "done", null] as const;
const AGENTS = TEXT.map((name, i) => ({ id: `a${i}`, org_id: "o1", name }));
const task = fc.record({
	org_id: fc.constantFrom("o1", "o1", "O1", "o2"),
	team: text,
	status: fc.constantFrom(...STATUS),
	agent_id: fc.constantFrom(...AGENTS.map((a) => a.id), "gone"),
	// Often null, so the rows a limit leaves out often have no hours at all.
	hours: fc.option(fc.integer({ min: -5, max: 40 }), { nil: null, freq: 2 }),
	score: fc.option(fc.constantFrom(0.5, 1.25, -2.5, 8), { nil: null }),
	person: fc.constantFrom("u1", "u2", "u3"),
	at: fc.constantFrom("2026-11-02T10:00:00Z", "2026-11-03T23:00:00Z", "2026-11-05T01:00:00Z"),
});
const tasks = fc.array(task, { maxLength: 30 });
const SOME_TASK = {
	org_id: "o1",
	team: "a",
	status: "open",
	agent_id: "a0",
	hours: 1,
	score: 0.5,
	person: "u1",
	at: "2026-11-02T10:00:00Z",
};

const MEMBERS = ["task.team", "task.agent.name", "task.status"] as const;
const op = fc.constantFrom(
	"equals",
	"notEquals",
	"in",
	"notIn",
	"contains",
	"startsWith",
	"gt",
	"lte",
	"set",
	"notSet",
);
const leaf: fc.Arbitrary<BoundFilter> = fc.oneof(
	fc.record({
		member: fc.constantFrom("task.team", "task.agent.name"),
		op,
		values: fc.array(fc.constantFrom<string>(...TEXT, "KELVIN", "ss", "Σ", "a"), { maxLength: 3 }),
	}),
	fc.record({
		member: fc.constant("task.status"),
		op,
		values: fc.array(fc.constantFrom("open", "OPEN", "Op", "done"), { maxLength: 2 }),
	}),
);
const filter = fc.oneof(leaf, fc.record({ any: fc.array(leaf, { minLength: 1, maxLength: 2 }) }));

const ADDITIVE = ["task.count", "task.hours", "task.avgHours", "task.perTask"];
const measures = fc.oneof(
	fc.subarray(ADDITIVE, { minLength: 1 }),
	fc.subarray([...ADDITIVE, "task.people", "task.score"], { minLength: 1 }),
);

const query: fc.Arbitrary<WireQuery> = fc
	.record({
		measures,
		dims: fc.subarray([...MEMBERS], { minLength: 1, maxLength: 2 }),
		filter: fc.option(filter, { nil: undefined }),
		limit: fc.option(fc.integer({ min: 0, max: 3 }), { nil: undefined }),
		other: fc.boolean(),
		total: fc.boolean(),
		grain: fc.option(fc.constant("day" as const), { nil: undefined }),
	})
	.map((r) => ({
		kind: "aggregate" as const,
		source: "task",
		measures: r.measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
		dimensions: r.dims.map((member, i) => ({ id: `d${i + 1}` as const, member })),
		...(r.filter === undefined ? {} : { filters: r.filter }),
		...(r.limit === undefined ? {} : { limit: r.limit, other: r.other }),
		total: r.total,
		...(r.grain === undefined
			? {}
			: {
					time: {
						dimension: "task.at",
						grain: r.grain,
						range: { from: "2026-11-01T00:00:00Z", to: "2026-11-08T00:00:00Z" },
					},
				}),
	}));

/** Hand-picked: the group a limit leaves out has no hours, so Other's hours are no value, not 0. */
const NO_HOURS_LEFT_OUT = {
	rows: [
		{ ...SOME_TASK, team: "Alpha", hours: 3 },
		{ ...SOME_TASK, team: "東京", hours: null },
	],
	query: {
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.hours" }],
		dimensions: [{ id: "d1", member: "task.team" }],
		limit: 1,
		other: true,
	} satisfies WireQuery,
};

/** Hand-picked: one person in the kept group and Other, so Other's distinct count is 1, not 1 - 1. */
const SAME_PERSON_LEFT_OUT = {
	rows: [
		{ ...SOME_TASK, team: "Alpha" },
		{ ...SOME_TASK, team: "東京" },
	],
	query: { ...NO_HOURS_LEFT_OUT.query, measures: [{ id: "m1", measure: "task.people" }] },
};

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { task: [{ id: "t0", ...SOME_TASK }], agent: AGENTS });
	// Every text column under a collation that ignores case: what the engine compares by code
	// point (tenants, binary members, substrings) must still be by code point.
	await db.exec(`
		CREATE COLLATION nocase (provider = icu, locale = 'und@colStrength=secondary', deterministic = false);
		ALTER TABLE task ALTER COLUMN org_id TYPE text COLLATE nocase,
			ALTER COLUMN team TYPE text COLLATE nocase, ALTER COLUMN status TYPE text COLLATE nocase;
		ALTER TABLE agent ALTER COLUMN name TYPE text COLLATE nocase;`);
});
afterAll(() => db.close());

async function load(rows: readonly DataRow[]): Promise<void> {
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

async function engine(input: OracleInput) {
	try {
		return (await runQuery(input, session(db))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

describe("Postgres equals the oracle on text that differs by case", () => {
	it("grouped, filtered, cut with Other and totalled", async () => {
		await fc.assert(
			fc.asyncProperty(tasks, query, async (rows, q) => {
				const withIds = rows.map((r, i) => ({ id: `t${i}`, ...r }));
				await load(withIds);
				const data = { task: withIds, agent: AGENTS };
				const input = { model, data, query: q, principal, now: NOW, calendar };
				expect(rounded(await engine(input))).toEqual(rounded(oracle(input)));
			}),
			{
				numRuns: 300,
				examples: [NO_HOURS_LEFT_OUT, SAME_PERSON_LEFT_OUT].map((e) => [e.rows, e.query]),
			},
		);
	}, 120_000);
});
