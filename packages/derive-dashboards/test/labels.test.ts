/**
 * A dimension labelled by another: rows group and filter by the id, answers and value lists
 * show the name, so two rows with one name never merge.
 */
import { type Doc, defineModel, type ViewerFor, validateModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { call } from "./fixture";

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {},
	sources: {
		task: {
			table: "ltask",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: {
				rules: [
					{ when: { roles: ["admin"] }, allow: "all" },
					{ allow: { column: "owner", op: "equals", viewer: "id" } },
				],
			},
			measures: { count: { kind: "count", merge: "sum", label: "Tasks" } },
			dimensions: {
				project: { kind: "string", column: "project_name", collation: "ci" },
				projectId: {
					kind: "string",
					column: "project_id",
					collation: "binary",
					shownAs: "project",
					values: "lookup",
				},
			},
		},
	},
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Tasks" },
	tabs: [
		{ id: "main", title: "Overview", layout: [{ widget: "byProject", x: 0, y: 0, w: 6, h: 4 }] },
	],
	widgets: {
		byProject: {
			kind: "bar",
			title: "By project",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					dimensions: [{ id: "p", member: "task.projectId" }],
				},
			},
		},
	},
	controls: [
		{
			id: "project",
			label: "Project",
			kind: "filter",
			member: "task.projectId",
			ops: ["equals"],
			values: "lookup",
			multi: true,
		},
	],
	scope: { bySource: {} },
};

const VIEWERS: Record<string, ViewerFor<typeof model>> = {
	admin: { id: "u1", tenant: { org: "a" }, roles: ["admin"] },
	member: { id: "u2", tenant: { org: "a" }, roles: [] },
	narrow: { id: "u3", tenant: { org: "a" }, roles: ["admin"] },
};

const db = new PGlite();
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE ltask (id text PRIMARY KEY, org_id text, owner text, project_id text, project_name text);
		INSERT INTO ltask VALUES
			('t1', 'a', 'u1', 'p1', 'Alpha'), ('t2', 'a', 'u1', 'p2', 'Alpha'),
			('t3', 'a', 'u2', 'p2', 'Alpha'), ('t4', 'a', 'u1', 'p3', 'Beta'),
			('t5', 'a', 'u1', 'p4', 'Zed'), ('t6', 'a', 'u1', 'p4', 'Aaron');`);
});
afterAll(() => db.close());

const dash = deriveDashboards({
	model,
	viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	// The narrow viewer may not read the names.
	access: {
		can: (viewer, _verb, r) =>
			!(viewer.id === "u3" && r.kind === "member" && r.id === "task.project"),
	},
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "tasks", document: doc }],
	trustedOrigins: ["https://app.example"],
});
const handler = (r: Request) => dash.handler(r);
const dashboardId = "default:tasks";

describe("a labelled dimension", () => {
	it("groups by the id and labels each value, so two projects named Alpha stay two", async () => {
		const r = await call(
			"/dashboards/tiles",
			"admin",
			{ dashboardId, tiles: [{ widgetId: "byProject" }] },
			{ handler },
		);
		const [result] = r.body.results;
		const ids = (result?.rows as unknown[][] | undefined)?.map((row) => row[0]);
		expect(ids?.toSorted()).toEqual(["p1", "p2", "p3", "p4"]);
		expect(result?.columns).toContainEqual(
			expect.objectContaining({
				member: "task.projectId",
				label: "Project",
				// p4 has two names (renamed, say): it keeps one, and crowds no other out.
				labels: { p1: "Alpha", p2: "Alpha", p3: "Beta", p4: expect.any(String) },
			}),
		);
	});

	it("labels only what the viewer's rows hold", async () => {
		const r = await call(
			"/dashboards/tiles",
			"member",
			{ dashboardId, tiles: [{ widgetId: "byProject" }] },
			{ handler },
		);
		expect(r.body.results[0]?.columns).toContainEqual(
			expect.objectContaining({ member: "task.projectId", labels: { p2: "Alpha" } }),
		);
	});

	it("lists ids with their labels, searched by the name, and reads chosen ids back", async () => {
		const listed = await call(
			"/dashboards/control-values",
			"admin",
			{ dashboardId, controlId: "project", search: "alp" },
			{ handler },
		);
		expect(listed.body).toEqual({
			values: ["p1", "p2"],
			more: false,
			labels: { p1: "Alpha", p2: "Alpha" },
		});
		const chosen = await call(
			"/dashboards/control-values",
			"admin",
			{ dashboardId, controlId: "project", keys: ["p3"] },
			{ handler },
		);
		expect(chosen.body).toEqual({ values: ["p3"], more: false, labels: { p3: "Beta" } });
	});

	it("names a value shown as another in a drill's path, never its id", async () => {
		const tile = (
			await call("/dashboards/tile", "admin", { dashboardId, widgetId: "byProject" }, { handler })
		).body as unknown as {
			rows: unknown[][];
			drill: { execution: string; answer: string };
		};
		const at = tile.rows.findIndex((r) => r[0] === "p3");
		const origin = { kind: "dashboard", dashboardId, widgetId: "byProject", picks: {} };
		const opened = await call(
			"/dashboards/drill",
			"admin",
			{
				state: {
					origin,
					execution: tile.drill.execution,
					path: [`${tile.drill.answer}#${String(at)}`],
					view: { by: "items" },
				},
			},
			{ handler },
		);
		const path = (opened.body as unknown as { path: { value: unknown }[] }).path;
		expect(path.map((c) => c.value)).toEqual(["Beta"]);
	});

	it("lists values in the order of their names, a value with two names once", async () => {
		const listed = await call(
			"/dashboards/control-values",
			"admin",
			{ dashboardId, controlId: "project" },
			{ handler },
		);
		expect(listed.body.values).toEqual(["p4", "p1", "p2", "p3"]);
		// A page short of the end says there is more, though a value past it has two names.
		const short = await call(
			"/dashboards/control-values",
			"admin",
			{ dashboardId, controlId: "project", limit: 3 },
			{ handler },
		);
		expect([short.body.values, short.body.more]).toEqual([["p4", "p1", "p2"], true]);
	});

	it("refuses whoever may not read the names, in answers and in value lists", async () => {
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.projectId" }],
		};
		const run = await call("/query/run", "narrow", { query }, { handler });
		expect(run.status).toBe(403);
		const values = await call("/meta/values", "narrow", { member: "task.projectId" }, { handler });
		expect(values.status).toBe(403);
	});

	it("refuses a shownAs that names no plain string dimension", () => {
		const bad = {
			...model,
			sources: {
				task: {
					...model.sources.task,
					dimensions: {
						...model.sources.task.dimensions,
						other: {
							kind: "string",
							column: "x",
							collation: "binary",
							shownAs: "projectId",
						} as const,
					},
				},
			},
		};
		expect(validateModel(bad).map((i: { code: string }) => i.code)).toContain("SHOWN_AS_UNKNOWN");
	});
});
