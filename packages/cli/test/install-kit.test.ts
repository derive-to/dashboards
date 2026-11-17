import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CodeDashboard, Model } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { postgresConnection } from "derive-dashboards";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { broadestViewer, detect, proposeModel, run, scanOf, starters } from "../src/index";

/**
 * The install kit on a SaaS shaped like the apps an agent meets: better-auth's own tables
 * (user, session, account, organization, member), projects and tasks under an organization,
 * invoices on it directly, and a task table that also keeps its organization itself.
 */
const db = new PGlite();
const connection = postgresConnection({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
});
const dir = join(tmpdir(), `dd-install-kit-${String(process.pid)}`);

const SCHEMA = `
CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL);
CREATE TABLE session (id text PRIMARY KEY, user_id text NOT NULL REFERENCES "user"(id), active_organization_id text);
CREATE TABLE account (id text PRIMARY KEY, user_id text NOT NULL REFERENCES "user"(id), provider text NOT NULL);
CREATE TABLE organization (id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE member (id text PRIMARY KEY, organization_id text NOT NULL REFERENCES organization(id), user_id text NOT NULL REFERENCES "user"(id), role text NOT NULL);
CREATE TABLE project (id text PRIMARY KEY, organization_id text NOT NULL REFERENCES organization(id), name text NOT NULL);
CREATE TABLE task (id text PRIMARY KEY, project_id text NOT NULL REFERENCES project(id), organization_id text NOT NULL, assignee_id text REFERENCES "user"(id), status text NOT NULL, urgent boolean NOT NULL, hours numeric(10,2) NOT NULL, created_at timestamptz NOT NULL);
CREATE TABLE invoice (id text PRIMARY KEY, organization_id text NOT NULL REFERENCES organization(id), amount_cents bigint NOT NULL, issued_on date NOT NULL);`;

function seedSql(): string {
	const rows: string[] = [
		`INSERT INTO "user" VALUES ('u1','Ada','ada@a.test'),('u2','Hal','hal@g.test');`,
		`INSERT INTO organization VALUES ('acme','Acme'),('globex','Globex');`,
		`INSERT INTO member VALUES ('m1','acme','u1','owner'),('m2','globex','u2','owner');`,
		`INSERT INTO project VALUES ('p1','acme','Website'),('p2','acme','App'),('p3','globex','Ops');`,
	];
	const statuses = ["open", "done", "review"];
	for (let i = 0; i < 40; i++) {
		const project = i % 4 === 3 ? "p3" : i % 2 === 0 ? "p1" : "p2";
		const org = project === "p3" ? "globex" : "acme";
		const day = String(1 + (i % 28)).padStart(2, "0");
		rows.push(
			`INSERT INTO task VALUES ('t${String(i)}','${project}','${org}','${org === "acme" ? "u1" : "u2"}','${statuses[i % 3] ?? "open"}',${String(i % 5 === 0)},${String(i % 7)},'2026-10-${day}T10:00:00Z');`,
		);
	}
	rows.push(
		`INSERT INTO invoice VALUES ('i1','acme',12000,'2026-10-01'),('i2','acme',8000,'2026-11-01'),('i3','globex',5000,'2026-11-02');`,
	);
	return rows.join("\n");
}

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(SCHEMA);
	await db.exec(seedSql());
});
afterAll(async () => {
	await db.close();
	await rm(dir, { recursive: true, force: true });
});

const io = () => {
	const out: string[] = [];
	const err: string[] = [];
	return {
		io: { cwd: dir, out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
		out,
		err,
	};
};

type Place = { widget: string; x: number; y: number; w: number; h: number };

const widgetIds = (board: CodeDashboard | undefined) => Object.keys(board?.document.widgets ?? {});

/** Every pair of a dashboard's widgets that sit on the same grid cells. */
const overlaps = (board: CodeDashboard | undefined) => {
	const layout: readonly Place[] = board?.document.tabs[0]?.layout ?? [];
	return layout.flatMap((a, i) =>
		layout
			.slice(i + 1)
			.filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
			.map((b) => [a.widget, b.widget]),
	);
};

/** The model with its tasks readable by admins only, through a named policy. */
function adminsOnlyTasks(base: Model): Model {
	const task = base.sources["task"];
	if (task === undefined) throw new Error("no task source");
	return {
		...base,
		policies: { admins: { rules: [{ when: { roles: ["admin"] }, allow: "all" }] } },
		sources: { ...base.sources, task: { ...task, policy: "admins" } },
	};
}

async function autoModel(): Promise<Model> {
	return proposeModel(await connection.introspect(), { organization: "organization_id" }).model;
}

describe("detect", () => {
	it("takes the organization as the tenant, and lists the user table as people, never a tenant", async () => {
		const found = detect(await connection.introspect());
		expect(found.pick).toMatchObject({
			candidate: { key: "organization", column: "organization_id", table: "organization" },
		});
		expect(found.tenants.some((t) => t.table === "user")).toBe(false);
		expect(found.owners.map((o) => o.table)).toEqual(["user"]);
	});

	it("leaves the choice to a person when two tenant-named tables tie as many tables", () => {
		const table = (name: string, fks: string[]) => ({
			name,
			kind: "table" as const,
			columns: [
				{ name: "id", type: "text" as const, nullable: false },
				...fks.map((c) => ({ name: c, type: "text" as const, nullable: false })),
			],
			keys: [{ columns: ["id"], primary: true }],
			foreignKeys: fks.map((c) => ({
				columns: [c],
				references: { table: c.slice(0, -3), columns: ["id"] },
			})),
			checks: [],
		});
		const found = detect({
			tables: [
				table("team", []),
				table("workspace", []),
				table("doc", ["team_id", "workspace_id"]),
				table("page", ["team_id", "workspace_id"]),
			],
		});
		expect(found.pick).toEqual({
			none: "team.team_id and workspace.workspace_id tie as many tables; say which one with --tenant.",
		});
	});
});

describe("init --tenant auto", () => {
	it("writes the model with the tenant it found, and says which", async () => {
		const { io: x, out } = io();
		expect(await run(["init", "--tenant", "auto", "--out", "model.ts"], x, { connection })).toBe(0);
		expect(out[0]).toBe("Tenant: organization, by organization_id (ties 4 of 8 tables).");
		expect(await readFile(join(dir, "model.ts"), "utf8")).toContain('"organization_id"');
	});
});

describe("scan", () => {
	it("says what the database splits on and the steps left", async () => {
		const found = await scanOf({ connection }, dir);
		expect(found).toMatchObject({ database: { tables: 8 } });
		expect(found.next).toContainEqual(
			"derive-dashboards init --tenant auto   (picks organization.organization_id; confirm with the user)",
		);
		const { io: x, out } = io();
		expect(await run(["scan", "--json"], x, { connection })).toBe(0);
		expect(JSON.parse(out.join("\n"))).toMatchObject({ app: { installed: false } });
	});
});

describe("add dashboards", () => {
	it("makes the task starter first, with its trend, a bar by each field of few values, and its top projects", async () => {
		const [first] = starters(await autoModel(), new Map([["task.status", 3]]));
		expect(first).toMatchObject({
			key: "task",
			document: { widgets: { top: { kind: "table", title: "Task by project" } } },
		});
		expect(widgetIds(first)).toEqual(["count", "hours", "trend", "by_status", "by_urgent", "top"]);
		expect(overlaps(first)).toEqual([]);
	});

	it("runs every tile once and writes the starters", async () => {
		const { io: x, out, err } = io();
		const model = await autoModel();
		expect(await run(["add", "dashboards", "--out", "starters.ts"], x, { connection, model })).toBe(
			0,
		);
		expect(err).toEqual([]);
		expect(out.at(-1)).toBe("Every tile answered once against the database.");
		expect(await readFile(join(dir, "starters.ts"), "utf8")).toContain("export const STARTERS");
	});
});

describe("verify", () => {
	it("passes when every source reads only its own tenant's rows", async () => {
		const { io: x, out } = io();
		expect(await run(["verify"], x, { connection, model: await autoModel() })).toBe(0);
		expect(out.at(-1)).toMatch(/^Every source read only its own tenant's rows \(\d+ checks\)\.$/u);
		expect(out.some((l) => l.includes("task as acme: library 30, by hand 30"))).toBe(true);
		expect(out.some((l) => l.includes("as a tenant with no rows: library 0, by hand 0"))).toBe(
			true,
		);
	});

	it("fails when a task's own organization disagrees with its project's", async () => {
		await db.exec(`UPDATE task SET organization_id = 'globex' WHERE id = 't0'`);
		try {
			const { io: x, out } = io();
			expect(await run(["verify"], x, { connection, model: await autoModel() })).toBe(1);
			expect(out).toContainEqual(
				expect.stringMatching(
					/^ {2}FAIL {2}task as acme: .*its way through project says 30, so the two ways to the tenant disagree$/u,
				),
			);
		} finally {
			await db.exec(`UPDATE task SET organization_id = 'acme' WHERE id = 't0'`);
		}
	});

	it("asks as the broadest viewer the policies name, so a policy source is read in full", async () => {
		const model = adminsOnlyTasks(await autoModel());
		expect(broadestViewer(model)).toEqual({
			id: "derive-dashboards-verify",
			roles: ["admin"],
			attributes: {},
		});
		const { io: x, out } = io();
		expect(await run(["verify"], x, { connection, model })).toBe(0);
		expect(out).toContain(
			"  ok    task as acme: library 30, by hand 30 (a policy or where: may read fewer, never more)",
		);
	});

	it("has nothing to keep apart in an app of one tenant", async () => {
		const { io: x, out } = io();
		const model = proposeModel(await connection.introspect(), {}).model;
		expect(await run(["verify"], x, { connection, model })).toBe(0);
		expect(out).toEqual([
			"The model has one tenant: every viewer reads every row, so there is nothing to keep apart.",
		]);
	});
});
