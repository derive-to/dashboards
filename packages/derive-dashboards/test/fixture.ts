/**
 * One handler over a tiny task table in PGlite, shared by the runtime's tests. Importing this
 * module opens the database for the importing test file and closes it after.
 */
import type { Doc, Viewer } from "@derive-dashboards/core";
import { defineModel } from "@derive-dashboards/core";
import { foldFunctionSql } from "@derive-dashboards/core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect } from "vitest";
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

export const VIEWERS: Record<string, Viewer> = {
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

export const dash = deriveDashboards({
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

export type Body = {
	results: { rows?: unknown; columns?: unknown; error?: { code: string } }[];
	error?: { code: string };
	sources?: unknown;
	dashboards?: unknown;
};

export async function call(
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
	const type = response.headers.get("content-type") ?? "";
	if (!type.startsWith("application/x-ndjson"))
		return { status: response.status, body: (await response.json()) as Body };
	return { status: response.status, body: { results: fromLines(await response.text()) } };
}

/** The tile answers of an NDJSON stream, in request order; the stream must end with done. */
function fromLines(text: string): Body["results"] {
	const lines = text
		.trim()
		.split("\n")
		.map(
			(line) => JSON.parse(line) as { i?: number; result?: object; error?: object; done?: true },
		);
	expect(lines.at(-1)).toEqual({ done: true });
	const results: Body["results"] = [];
	for (const line of lines.slice(0, -1))
		results[line.i ?? -1] = line.result ?? { error: line.error };
	return results;
}

export const tiles = (picks?: unknown) => ({
	dashboardId: "default:tasks",
	tiles: [{ widgetId: "byStatus" }],
	...(picks === undefined ? {} : { picks }),
});
export const rowsOf = (r: { body: Body }) => r.body.results[0]?.rows;
