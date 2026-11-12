import type { Doc, Viewer } from "@derive-dashboards/core";
import { defineModel } from "@derive-dashboards/core";
import { foldFunctionSql } from "@derive-dashboards/core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresSource } from "../src/index";

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {},
	sources: {
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: {
				rules: [
					{ when: { roles: ["admin"] }, allow: "all" },
					{ allow: { column: "owner", op: "equals", viewer: "id" } },
				],
			},
			measures: { count: { kind: "count", merge: "sum", label: "Tasks" } },
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
		},
	},
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Tasks" },
	tabs: [
		{ id: "main", title: "Overview", layout: [{ widget: "byStatus", x: 0, y: 0, w: 6, h: 4 }] },
	],
	widgets: {
		byStatus: {
			kind: "bar",
			title: "By status",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					dimensions: [{ id: "s", member: "task.status" }],
				},
			},
		},
	},
	controls: [
		{
			id: "status",
			label: "Status",
			kind: "filter",
			member: "task.status",
			ops: ["equals"],
			multi: false,
		},
	],
	scope: { bySource: {} },
};

const VIEWERS: Record<string, Viewer> = {
	admin: { id: "u1", tenant: { org: "a" }, roles: ["admin"] },
	member: { id: "u2", tenant: { org: "a" }, roles: [] },
	other: { id: "u9", tenant: { org: "b" }, roles: ["admin"] },
};

const db = new PGlite();
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE task (id text PRIMARY KEY, org_id text, owner text, status text, created_at timestamptz);
		INSERT INTO task VALUES
			('t1', 'a', 'u1', 'done', '2026-11-01T10:00:00Z'), ('t2', 'a', 'u2', 'done', '2026-11-02T10:00:00Z'),
			('t3', 'a', 'u2', 'open', '2026-11-03T10:00:00Z'), ('t4', 'b', 'u9', 'open', '2026-11-03T10:00:00Z');`);
});
afterAll(() => db.close());

const dash = deriveDashboards({
	model,
	viewer: (request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	access: { can: (viewer) => viewer.id !== "blocked" },
	sources: {
		main: postgresSource({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "tasks", document: doc }],
});

type Body = {
	results: { rows?: unknown; columns?: unknown; error?: { code: string } }[];
	error?: { code: string };
	sources?: unknown;
	dashboards?: unknown;
};

async function call(
	path: string,
	viewer: string | null,
	body?: unknown,
): Promise<{ status: number; body: Body }> {
	const response = await dash.handler(
		new Request(`http://app.test/api/dashboards${path}`, {
			method: body === undefined ? "GET" : "POST",
			headers: viewer === null ? {} : { "x-viewer": viewer },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		}),
	);
	return { status: response.status, body: (await response.json()) as Body };
}

const tiles = (picks?: unknown) => ({
	dashboardId: "default:tasks",
	tiles: [{ widgetId: "byStatus" }],
	...(picks === undefined ? {} : { picks }),
});
const rowsOf = (r: { body: Body }) => r.body.results[0]?.rows;

describe("the handler", () => {
	it("refuses a request with no viewer", async () => {
		expect((await call("/meta", null)).status).toBe(401);
		expect((await call("/dashboards/tiles", null, tiles())).status).toBe(401);
	});

	it("refuses a viewer `can` says no to", async () => {
		VIEWERS["blocked"] = { id: "blocked", tenant: { org: "a" }, roles: ["admin"] };
		expect(
			await call("/dashboards/get", "blocked", { dashboardId: "default:tasks" }),
		).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
	});

	it("answers a tile under the viewer's tenant and policy", async () => {
		expect(rowsOf(await call("/dashboards/tiles", "admin", tiles()))).toEqual([
			["done", { t: "int", v: "2" }],
			["open", { t: "int", v: "1" }],
		]);
		expect(rowsOf(await call("/dashboards/tiles", "member", tiles()))).toEqual([
			["done", { t: "int", v: "1" }],
			["open", { t: "int", v: "1" }],
		]);
		expect(rowsOf(await call("/dashboards/tiles", "other", tiles()))).toEqual([
			["open", { t: "int", v: "1" }],
		]);
	});

	it("applies a viewer's pick and reports a bad one on its tile", async () => {
		const picked = await call(
			"/dashboards/tiles",
			"admin",
			tiles({ status: { op: "equals", values: ["open"] } }),
		);
		expect(rowsOf(picked)).toEqual([["open", { t: "int", v: "1" }]]);
		const bad = await call(
			"/dashboards/tiles",
			"admin",
			tiles({ status: { op: "in", values: ["open"] } }),
		);
		expect(bad.body.results[0]).toMatchObject({ error: { code: "PICK_INVALID" } });
	});

	it("labels columns from the model", async () => {
		const result = await call("/dashboards/tiles", "admin", tiles());
		expect(result.body.results[0]?.columns).toEqual([
			{ as: "d1", label: "Status", type: "string" },
			{ as: "m1", label: "Tasks", type: "int" },
		]);
	});

	it("returns 400 for a body it does not accept and 404 for an unknown dashboard", async () => {
		expect(
			(await call("/dashboards/tiles", "admin", { dashboardId: "default:tasks", tiles: [] }))
				.status,
		).toBe(400);
		expect((await call("/dashboards/get", "admin", { dashboardId: "default:nope" })).status).toBe(
			404,
		);
		expect((await call("/nowhere", "admin")).status).toBe(404);
	});

	it("lists the dashboards and members a viewer may use", async () => {
		expect((await call("/meta", "member")).body).toEqual({
			sources: [
				{
					name: "task",
					measures: [{ id: "task.count", label: "Tasks" }],
					dimensions: [
						{ id: "task.status", label: "status" },
						{ id: "task.createdAt", label: "createdAt" },
					],
				},
			],
			dashboards: [{ id: "default:tasks", title: "Tasks" }],
		});
	});
});
