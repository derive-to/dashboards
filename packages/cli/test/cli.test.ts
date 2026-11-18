import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TABLES } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { postgresConnection, postgresStore } from "derive-dashboards";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type CliConfig, proposeModel, run } from "../src/index";

/** A small host schema: a tenant table, a child through a required key, an optional key, and a table with no way to a tenant. */
const SCHEMA = `
CREATE TABLE team (id text PRIMARY KEY, org_id text NOT NULL, name text NOT NULL);
CREATE TABLE person (id text PRIMARY KEY, org_id text NOT NULL, email citext, active boolean);
CREATE TABLE ticket (
	id text PRIMARY KEY,
	team_id text NOT NULL REFERENCES team (id),
	owner_id text REFERENCES person (id),
	status text NOT NULL,
	estimate numeric(6, 1),
	price_cents bigint,
	score float8,
	opened_at timestamptz NOT NULL
);
CREATE TABLE audit (id text PRIMARY KEY, note text);
CREATE TABLE log_line (msg text);`;

const db = new PGlite();
const source = postgresConnection({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
});

beforeAll(async () => {
	// The fold function every case-insensitive dimension needs, as an app adds it in a migration.
	await db.exec(foldFunctionSql());
	await db.exec("CREATE DOMAIN citext AS text;");
	await db.exec(SCHEMA);
});
afterAll(() => db.close());

/** A value the test expects to be there. */
function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("Expected a value.");
	return value;
}

function output() {
	const out: string[] = [];
	const err: string[] = [];
	return {
		io: { cwd: "", out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
		out,
		err,
	};
}

describe("init", () => {
	it("ties each table to the tenant by its columns or a required key, and names what it left out", async () => {
		const { model, notes } = proposeModel(await source.introspect(), { org: "org_id" });
		expect(Object.keys(model.sources).toSorted()).toEqual(["person", "team", "ticket"]);
		expect(model.sources["ticket"]).toMatchObject({
			key: ["id"],
			time: "openedAt",
			tenant: { via: "team" },
			policy: { via: "team" },
			joins: {
				team: { to: "team", on: [["team_id", "id"]], relationship: "many_to_one" },
				owner: { to: "person", on: [["owner_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				estimate: { kind: "sum", numeric: { scale: 1, stored: "decimal" } },
				price: { kind: "sum", of: "price_cents", numeric: { scale: 2, stored: "minor_units" } },
				score: { kind: "sum", numeric: "float" },
			},
			dimensions: {
				status: { kind: "string", collation: "binary" },
				openedAt: { kind: "time", storage: "timestamptz" },
			},
		});
		expect(model.sources["person"]?.dimensions["active"]).toEqual({
			kind: "boolean",
			column: "active",
		});
		expect(notes).toContain(
			"log_line has no unique key, so it is left out. Add a primary key to read it.",
		);
		expect(notes).toContain(
			"audit has no org_id and no foreign key to a table that does, so it is left out.",
		);
		expect(notes).toContain(
			"team: every viewer in the tenant reads every row. Confirm, or give it a policy.",
		);
	});

	it("writes the proposal as a module and refuses to overwrite one without --force", async () => {
		const cwd = await mkdtemp(join(tmpdir(), "dd-cli-"));
		const first = output();
		const config: CliConfig = { connection: source };
		expect(await run(["init", "--tenant", "org=org_id"], { ...first.io, cwd }, config)).toBe(0);
		const text = await readFile(join(cwd, "dashboards.model.ts"), "utf8");
		expect(text).toContain("export const model = defineModel({");
		expect(text).toContain('tenant: {\n\t\t\t\tvia: "team"\n\t\t\t}');
		const again = output();
		expect(await run(["init", "--tenant", "org=org_id"], { ...again.io, cwd }, config)).toBe(2);
		expect(again.err).toEqual(["dashboards.model.ts exists. Pass --force to overwrite it."]);
	});
});

describe("check", () => {
	it("passes a proposed model and names every problem in a wrong one", async () => {
		const { model } = proposeModel(await source.introspect(), { org: "org_id" });
		const ok = output();
		expect(await run(["check"], ok.io, { connection: source, model })).toBe(0);
		const team = must(model.sources["team"]);
		const wrong = {
			...model,
			sources: {
				...model.sources,
				team: {
					...team,
					key: ["name"],
					dimensions: {
						...team.dimensions,
						gone: { kind: "string" as const, column: "gone", collation: "binary" as const },
					},
				},
			},
		};
		const bad = output();
		expect(await run(["check"], bad.io, { connection: source, model: wrong })).toBe(1);
		expect(bad.err).toEqual([
			'  COLUMN_NOT_FOUND  sources.team: "team" has no column "gone".',
			'  KEY_NOT_UNIQUE  sources.team.key: (name) is not a unique key of "team". Add one, or mark a view unproven.',
		]);
	});

	it("checks a source of its own sql by the columns its query gives, and names one it lacks", async () => {
		const { model } = proposeModel(await source.introspect(), { org: "org_id" });
		const { table: _table, schema: _schema, ...team } = must(model.sources["team"]);
		const open = { ...team, sql: "SELECT id, org_id, name FROM team WHERE name <> ''" };
		const ok = output();
		const good = { ...model, sources: { ...model.sources, team: open } };
		expect(await run(["check"], ok.io, { connection: source, model: good })).toBe(0);
		const lacking = { ...open, sql: "SELECT id, org_id FROM team" };
		const bad = output();
		const wrong = { ...model, sources: { ...model.sources, team: lacking } };
		expect(await run(["check"], bad.io, { connection: source, model: wrong })).toBe(1);
		expect(bad.err.join("\n")).toMatch(/SQL_NOT_RUNNABLE {2}sources\.team\.sql: .*name/u);
	});

	it("checks each connection's sources against it, and leaves a custom source to --conformance", async () => {
		const { model } = proposeModel(await source.introspect(), { org: "org_id" });
		// A source no other joins, read through a custom source of its own.
		const people = { ...must(model.sources["person"]), in: "api" };
		const split = { ...model, sources: { ...model.sources, people } };
		const io = output();
		const config = {
			model: split,
			connections: {
				main: source,
				api: { kind: "custom" as const, answer: () => Promise.resolve([]) },
			},
		};
		expect(await run(["check"], io.io, config)).toBe(0);
		expect(io.out.join("\n")).toMatch(
			/people: read through a custom source; check it with --conformance/u,
		);
	});

	it("refuses a connection that is neither a connection nor a custom source, naming it", async () => {
		const { model } = proposeModel(await source.introspect(), { org: "org_id" });
		const io = output();
		// A raw pool, passed by mistake where nodePostgres(pool).connection belongs.
		const config = { model, connections: { main: { query: () => null } } as never };
		expect(await run(["check"], io.io, config)).toBe(2);
		expect(io.err.join("\n")).toMatch(/connection "main" is neither/u);
	});

	it("refuses a join whose target columns are not a unique key", async () => {
		const { model } = proposeModel(await source.introspect(), { org: "org_id" });
		const ticket = must(model.sources["ticket"]);
		const joins = {
			...ticket.joins,
			team: {
				to: "team",
				on: [["team_id", "name"]] as const,
				relationship: "many_to_one" as const,
			},
		};
		const bad = output();
		expect(
			await run(["check"], bad.io, {
				connection: source,
				model: { ...model, sources: { ...model.sources, ticket: { ...ticket, joins } } },
			}),
		).toBe(1);
		expect(bad.err).toEqual([
			'  JOIN_KEY_NOT_UNIQUE  sources.ticket.joins.team: (name) is not a unique key of "team", so the join could repeat rows.',
		]);
	});
});

describe("generate --diff", { timeout: 30_000 }, () => {
	const dd = new PGlite();
	const database = postgresStore({
		run: async (text, params) => (await dd.query<Record<string, unknown>>(text, [...params])).rows,
		transaction: (fn) =>
			dd.transaction((tx) =>
				fn(
					async (text, params) => (await tx.query<Record<string, unknown>>(text, [...params])).rows,
				),
			),
	});
	afterAll(() => dd.close());

	/** Runs `generate --diff` and reads the SQL it wrote. */
	async function diff(): Promise<string> {
		const cwd = await mkdtemp(join(tmpdir(), "dd-diff-"));
		const { io } = output();
		expect(
			await run(
				["generate", "--orm", "sql", "--diff", "--out", "d.sql"],
				{ ...io, cwd },
				{ database },
			),
		).toBe(0);
		return readFile(join(cwd, "d.sql"), "utf8");
	}

	it("writes every table for an empty database, and only the missing column for an older one", async () => {
		const fresh = await diff();
		expect(fresh.match(/CREATE TABLE/gu)).toHaveLength(Object.keys(TABLES).length);
		await dd.exec(fresh);
		await dd.exec('ALTER TABLE "dd_dashboard" DROP COLUMN "default_of" CASCADE');
		const older = await diff();
		expect(older).not.toMatch(/CREATE TABLE/u);
		expect(older).toContain('ALTER TABLE "dd_dashboard" ADD COLUMN IF NOT EXISTS "default_of"');
		await dd.exec(older);
		expect(await diff()).not.toMatch(/ALTER TABLE/u);
	});

	it("is refused without --orm sql", async () => {
		const { io } = output();
		expect(
			await run(["generate", "--orm", "drizzle", "--diff", "--out", "x.ts"], io, { database }),
		).toBe(2);
	});
});
