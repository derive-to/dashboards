import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgresSource } from "derive-dashboards";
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
const source = postgresSource({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
});

beforeAll(async () => {
	await db.exec("CREATE DOMAIN citext AS text;");
	await db.exec(SCHEMA);
});
afterAll(() => db.close());

/** A value the test expects to be there. */
function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("Expected a value.");
	return value;
}

function io() {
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
		const first = io();
		const config: CliConfig = { source };
		expect(await run(["init", "--tenant", "org=org_id"], { ...first.io, cwd }, config)).toBe(0);
		const text = await readFile(join(cwd, "dashboards.model.ts"), "utf8");
		expect(text).toContain("export const model = defineModel({");
		expect(text).toContain('tenant: {\n\t\t\t\tvia: "team"\n\t\t\t}');
		const again = io();
		expect(await run(["init", "--tenant", "org=org_id"], { ...again.io, cwd }, config)).toBe(2);
		expect(again.err).toEqual(["dashboards.model.ts exists. Pass --force to overwrite it."]);
	});
});

describe("check", () => {
	it("passes a proposed model and names every problem in a wrong one", async () => {
		const { model } = proposeModel(await source.introspect(), { org: "org_id" });
		const ok = io();
		expect(await run(["check"], ok.io, { source, model })).toBe(0);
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
		const bad = io();
		expect(await run(["check"], bad.io, { source, model: wrong })).toBe(1);
		expect(bad.err).toEqual([
			'  COLUMN_NOT_FOUND  sources.team: "team" has no column "gone".',
			'  KEY_NOT_UNIQUE  sources.team.key: (name) is not a unique key of "team". Add one, or mark a view unproven.',
		]);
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
		const bad = io();
		expect(
			await run(["check"], bad.io, {
				source,
				model: { ...model, sources: { ...model.sources, ticket: { ...ticket, joins } } },
			}),
		).toBe(1);
		expect(bad.err).toEqual([
			'  JOIN_KEY_NOT_UNIQUE  sources.ticket.joins.team: (name) is not a unique key of "team", so the join could repeat rows.',
		]);
	});
});

describe("generate", () => {
	it("writes the library's tables for Drizzle and for Kysely", async () => {
		const cwd = await mkdtemp(join(tmpdir(), "dd-cli-"));
		const { io: quiet } = io();
		expect(await run(["generate", "--orm", "drizzle", "--out", "dd.ts"], { ...quiet, cwd })).toBe(
			0,
		);
		const drizzle = await readFile(join(cwd, "dd.ts"), "utf8");
		expect(drizzle).toContain('export const dd_dashboard = pgTable("dd_dashboard", {');
		expect(drizzle).toContain(
			'\tcurrent_version: bigint("current_version", { mode: "number" }).notNull(),',
		);
		expect(await run(["generate", "--orm", "kysely", "--out", "dd.ts"], { ...quiet, cwd })).toBe(0);
		expect(await readFile(join(cwd, "dd.ts"), "utf8")).toContain("\t\tarchived_at: string | null;");
		expect(await run(["generate", "--orm", "prisma", "--out", "dd.ts"], { ...quiet, cwd })).toBe(2);
	});
});
