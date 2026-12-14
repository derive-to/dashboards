import { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { EngineError, foldFunctionSql, postgres, runQuery } from "../src/engine/index";
import { read } from "../src/engine/read";
import { sql } from "../src/engine/sql";
import { sqlSelection } from "../src/engine/sql-reader";
import { defineModel, type Principal, type WireQuery } from "../src/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";

/**
 * A tenant column of any type compares in its own type, so an index on it answers the test,
 * and still by its text form code point for code point: a viewer's tenant that the type reads
 * more loosely (an upper-case or braced uuid, "007" or " 7" for 7, "O1" under a collation that
 * ignores case) matches no row the oracle would not. A child row reached through a via join
 * reads its parent's tenant and policy in one test of the parent.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		line: {
			table: "line",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org" } },
			policy: { rules: [{ allow: { column: "owner", op: "equals", viewer: "id" } }] },
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				team: { kind: "string", column: "team", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
		item: {
			table: "item",
			in: "main",
			key: ["id"],
			tenant: { via: "line" },
			policy: { via: "line" },
			joins: { line: { to: "line", on: [["line_id", "id"]], relationship: "many_to_one" } },
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				kind: { kind: "string", column: "kind", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});

type Column = { type: string; stored: readonly string[]; viewers: readonly string[] };

const UUID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
const OTHER_UUID = "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22";
const INTS = ["7", "42", "-3"];

/** Each tenant column type: the values rows hold (as their text form) and viewers' tenants. */
const COLUMNS: Record<string, Column> = {
	uuid: {
		type: "uuid",
		stored: [UUID, OTHER_UUID],
		viewers: [UUID, OTHER_UUID, UUID.toUpperCase(), `{${UUID}}`, UUID.replaceAll("-", "")],
	},
	integer: { type: "integer", stored: INTS, viewers: [...INTS, "007", " 7", "+7", "2147483647"] },
	bigint: {
		type: "bigint",
		stored: [...INTS, "9007199254740993"],
		viewers: [...INTS, "07", "9007199254740993"],
	},
	text: { type: "text", stored: ["o1", "O1", "o2"], viewers: ["o1", "O1", "o2", "o1 "] },
	"text that ignores case": {
		type: "text COLLATE loose",
		stored: ["o1", "O1", "ö1"],
		viewers: ["o1", "O1", "ö1", "Ö1"],
	},
};

const LOOSE = `CREATE COLLATION loose (provider = icu, locale = 'und@colStrength=primary', deterministic = false)`;

type Line = { id: string; org: string; owner: string; team: string; at: string };
type Item = { id: string; line_id: string; kind: string; at: string };

/** Instants in a week, the week before it, and outside both. */
const AT = [
	"2026-11-03T10:00:00Z",
	"2026-11-05T23:00:00Z",
	"2026-10-29T08:00:00Z",
	"2026-09-01T00:00:00Z",
];

const rowsOf = (column: Column) =>
	fc
		.array(
			fc.record({
				org: fc.constantFrom(...column.stored),
				owner: fc.constantFrom("u1", "u2"),
				team: fc.constantFrom("red", "blue"),
				at: fc.constantFrom(...AT),
			}),
			{ maxLength: 8 },
		)
		.chain((lines) =>
			fc
				.array(
					fc.record({
						line: fc.nat({ max: Math.max(0, lines.length) }),
						kind: fc.constantFrom("a", "b"),
						at: fc.constantFrom(...AT),
					}),
					{ maxLength: 10 },
				)
				.map((items) => ({
					lines: lines.map((l, i): Line => ({ id: `l${i}`, ...l })),
					// An item whose line is past the last has no parent: it is never visible.
					items: items.map(
						(entry, i): Item => ({
							id: `i${i}`,
							line_id: `l${entry.line}`,
							kind: entry.kind,
							at: entry.at,
						}),
					),
				})),
		);

const QUERIES: WireQuery[] = [
	{
		kind: "aggregate",
		source: "line",
		measures: [{ id: "m1", measure: "line.count" }],
		dimensions: [{ id: "d1", member: "line.team" }],
	},
	{
		kind: "aggregate",
		source: "item",
		measures: [{ id: "m1", measure: "item.count" }],
		dimensions: [{ id: "d1", member: "item.kind" }],
		total: true,
	},
	// By day, with each group's whole and the week before's: a fold reads only what its query reads.
	...(["line", "item"] as const).map(
		(source): WireQuery => ({
			kind: "aggregate",
			source,
			measures: [{ id: "m1", measure: `${source}.count` }],
			dimensions: [{ id: "d1", member: source === "line" ? "line.team" : "item.kind" }],
			time: {
				dimension: `${source}.at`,
				grain: "day",
				range: { from: "2026-11-02T00:00:00Z", to: "2026-11-09T00:00:00Z" },
				compare: "previous_period",
				whole: true,
			},
			total: true,
		}),
	),
];

const NOW = new Date(Date.UTC(2026, 10, 11));
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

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

async function selectedIds(db: PGlite, principal: Principal) {
	const range = { from: "2026-11-02T00:00:00Z", to: "2026-11-09T00:00:00Z" };
	const selected = await sqlSelection(
		{
			model,
			principal,
			now: NOW,
			calendar,
			source: "item",
			filters: { member: "item.kind", op: "equals", values: ["a"] },
			time: { dimension: "item.at", range },
		},
		session(db),
		postgres,
	);
	const rows = await read(selected.base, sql`SELECT id FROM (${selected.rows}) t ORDER BY id`);
	return rows.map((row) => row[0]);
}

function eligibleItems(lines: Line[], items: Item[], tenant: string) {
	const visible = new Set(
		lines.filter((l) => l.org === tenant && l.owner === "u1").map((l) => l.id),
	);
	return items
		.filter(
			(i) =>
				visible.has(i.line_id) && i.kind === "a" && i.at >= "2026-11-02" && i.at < "2026-11-09",
		)
		.map((i) => i.id)
		.toSorted();
}

it("reports a tenant and policy parent once even without a joined field", async () => {
	const principal = { channel: "user", viewer: { id: "reader", tenant: { org: "1" } } } as const;
	const query = {
		kind: "aggregate",
		source: "item",
		measures: [{ id: "m1", measure: "item.count" }],
	} as const;
	const reads: unknown[] = [];
	await runQuery(
		{ model, principal, query, now: NOW, calendar },
		{
			run: (statement) => {
				reads.push(statement.sources);
				return Promise.resolve({ rows: [["0"]] });
			},
		},
	);
	expect(reads).toEqual([["item", "line"]]);
});

describe.each(Object.entries(COLUMNS))("A %s tenant column", (_name, column) => {
	let db: PGlite;
	beforeAll(async () => {
		db = new PGlite();
		await db.exec(foldFunctionSql());
		if (column.type.includes("loose")) await db.exec(LOOSE);
		await db.exec(`CREATE TABLE line (id text PRIMARY KEY, org ${column.type}, owner text, team text, at timestamptz);
			CREATE INDEX ON line (org);
			CREATE TABLE item (id text PRIMARY KEY, line_id text, kind text, at timestamptz);`);
	});
	afterAll(() => db.close());

	it("is answered by an index on the column", async () => {
		const statements: { text: string; params: readonly unknown[] }[] = [];
		const principal: Principal = {
			channel: "user",
			viewer: { id: "u1", tenant: { org: column.stored[0] ?? "" } },
		};
		const input = { model, query: QUERIES[0] as WireQuery, principal, now: NOW, calendar };
		await runQuery(input, {
			run: (statement) => {
				statements.push(statement);
				return session(db).run(statement);
			},
		});
		await db.exec("SET enable_seqscan = off");
		const plans = await Promise.all(
			statements.map((s) => db.query<{ "QUERY PLAN": string }>(`EXPLAIN ${s.text}`, [...s.params])),
		);
		await db.exec("RESET enable_seqscan");
		const text = plans.flatMap((p) => p.rows.map((r) => r["QUERY PLAN"])).join("\n");
		expect(text).toMatch(
			/Index (Only )?Scan using line_org_idx|Bitmap Index Scan on line_org_idx/u,
		);
	});

	it("matches the rows the oracle reads, through a via join too", async () => {
		await fc.assert(
			fc.asyncProperty(
				rowsOf(column),
				fc.constantFrom(...column.viewers),
				fc.constantFrom(...QUERIES),
				async ({ lines, items }, tenant, query) => {
					await db.exec("DELETE FROM line; DELETE FROM item");
					for (const l of lines) {
						// oxlint-disable-next-line no-await-in-loop -- rows are few
						await db.query("INSERT INTO line VALUES ($1, $2, $3, $4, $5)", [
							l.id,
							l.org,
							l.owner,
							l.team,
							l.at,
						]);
					}
					for (const item of items) {
						// oxlint-disable-next-line no-await-in-loop -- rows are few
						await db.query("INSERT INTO item VALUES ($1, $2, $3, $4)", [
							item.id,
							item.line_id,
							item.kind,
							item.at,
						]);
					}
					const principal: Principal = {
						channel: "user",
						viewer: { id: "u1", tenant: { org: tenant } },
					};
					const data = { line: lines, item: items };
					const input = { model, data, query, principal, now: NOW, calendar };
					expect(await engine(db, input)).toEqual(oracle(input));
					expect(await selectedIds(db, principal)).toEqual(eligibleItems(lines, items, tenant));
				},
			),
			{ numRuns: 60 },
		);
	}, 60_000);
});

describe("A child whose tenant and policy are both its parent's", () => {
	it("tests the parent once, for both", async () => {
		const db = new PGlite();
		await db.exec(`CREATE TABLE line (id text PRIMARY KEY, org text, owner text, team text, at timestamptz);
			CREATE TABLE item (id text PRIMARY KEY, line_id text, kind text, at timestamptz);`);
		const texts: string[] = [];
		const principal: Principal = { channel: "user", viewer: { id: "u1", tenant: { org: "o1" } } };
		const input = { model, query: QUERIES[1] as WireQuery, principal, now: NOW, calendar };
		await runQuery(input, {
			run: (statement) => {
				texts.push(statement.text);
				return session(db).run(statement);
			},
		});
		await db.close();
		for (const text of texts) expect(text.split("EXISTS").length - 1).toBe(1);
	});
});

describe("A viewer's tenant the column's type cannot read", () => {
	it("is refused by the database, not read as no rows", async () => {
		const db = new PGlite();
		await db.exec(
			"CREATE TABLE line (id text PRIMARY KEY, org integer, owner text, team text, at timestamptz)",
		);
		const principal: Principal = { channel: "user", viewer: { id: "u1", tenant: { org: "acme" } } };
		const input = { model, query: QUERIES[0] as WireQuery, principal, now: NOW, calendar };
		await expect(runQuery(input, session(db))).rejects.toThrow(/integer/u);
		await db.close();
	});
});
