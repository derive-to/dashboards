import {
	CONTEXT_HEADER,
	encodeContext,
	type Resource,
	type Viewer,
} from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/** A small task tracker in PGlite, two tenants, for the drill tests. */

import { doc, model } from "./drill-doc";

const db = new PGlite();
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE team (id text PRIMARY KEY, org_id text, name text);
		CREATE TABLE note (id text PRIMARY KEY, org_id text, kind text);
		INSERT INTO note VALUES ('n1', 'a', 'call');
		CREATE TABLE badge (id text PRIMARY KEY, org_id text, kind text);
		INSERT INTO badge VALUES ('b1', 'a', 'gold'), ('b2', 'a', 'gold');
		CREATE TABLE task (id text PRIMARY KEY, org_id text, team_id text, status text, priority text, title text, owner text, body text, created_at timestamptz);
		INSERT INTO team VALUES ('k1', 'a', 'Core'), ('k2', 'a', 'Web'), ('k9', 'b', 'Theirs');
		INSERT INTO task VALUES
			('t1', 'a', 'k1', 'open', 'high', 'Fix login', 'u1', 'x', '2026-11-01T10:00:00Z'),
			('t2', 'a', 'k1', 'open', 'low', 'Ship export', 'u2', 'y', '2026-11-02T10:00:00Z'),
			('t3', 'a', 'k2', 'done', 'high', 'Write docs', 'u2', 'z', '2026-11-03T10:00:00Z'),
			('t4', 'a', NULL, 'blocked', NULL, 'Wait', 'u1', 'w', '2026-11-03T12:00:00Z'),
			('t9', 'b', 'k9', 'open', 'high', 'Theirs', 'u9', 'v', '2026-11-02T10:00:00Z');`);
});
afterAll(() => db.close());

const VIEWERS: Record<string, Viewer & { tenant: { org: string } }> = {
	a: { id: "u1", tenant: { org: "a" }, roles: [] },
	b: { id: "u9", tenant: { org: "b" }, roles: [] },
	/** May not read the priority field on its own. */
	n: { id: "u3", tenant: { org: "a" }, roles: [] },
	/** Another person of tenant a, with the same access as `a`: a link `a` shares opens for them. */
	a2: { id: "u2", tenant: { org: "a" }, roles: [] },
	/** May not read the time field or a task's title on their own. */
	t: { id: "u4", tenant: { org: "a" }, roles: [] },
};

const dash = deriveDashboards({
	drill: true,
	model,
	itemLinks: { task: "/tasks/{key.id}" },
	viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	access: {
		can: (v: Viewer, _verb: string, r: Resource) =>
			!(v.id === "u3" && r.kind === "member" && r.id === "task.priority") &&
			!(v.id === "u3" && r.kind === "records") &&
			!(v.id === "u4" && r.kind === "member" && ["task.createdAt", "task.title"].includes(r.id)),
		// A badge's code is its key: only `a` may read it. Nobody may read a task's owner.
		sensitive: (v: Viewer, member: string) => v.id === "u1" && member === "badge.code",
	},
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "tasks", document: doc }],
	// Any JSON is a context here, so a test can draw a tile under one and drill under another.
	context: {
		schema: {
			"~standard": { version: 1, vendor: "test", validate: (value: unknown) => ({ value }) },
		},
	},
});

type Body = Record<string, unknown> & {
	error?: { code: string; message?: string };
	drill?: { execution: string; answer: string; closed?: { row: number; code: string }[] };
	rows?: unknown[][];
	summary?: Record<string, unknown> & { can?: Record<string, { ok: boolean }> };
	state?: Record<string, unknown>;
	path?: { label: string; value: unknown }[];
	view?: Record<string, unknown> & {
		by: string;
		items?: {
			id: string;
			key?: Record<string, unknown>;
			values: Record<string, unknown>;
			link?: string;
		}[];
		columns?: { member: string }[];
		offered?: { id: string }[];
		drill?: { answer: string; closed?: { row: number; code: string }[] };
		answer?: { rows: unknown[][] };
		next?: string;
	};
};

export async function post(path: string, viewer: string, body: unknown, context?: unknown) {
	const response = await dash.handler(
		new Request(`http://app.test/api/dashboards${path}`, {
			method: "POST",
			headers: {
				"x-viewer": viewer,
				...(context === undefined ? {} : { [CONTEXT_HEADER]: encodeContext(context) }),
			},
			body: JSON.stringify(body),
		}),
	);
	return { status: response.status, body: (await response.json()) as Body };
}

/** A tile's answer, with what a click on each row sends; under a context when one is given. */
export async function tile(viewer: string, widgetId: string, context?: unknown) {
	const { body } = await post(
		"/dashboards/tile",
		viewer,
		{ dashboardId: "default:tasks", widgetId },
		context,
	);
	return body;
}

/** What a click on one row of a sealed answer sends: the answer and the row's place; none for a row that does not open. */
export const ref = (
	d: { answer: string; closed?: { row: number }[] } | undefined,
	at: number,
	previous = false,
): string | undefined =>
	d === undefined || at < 0 || d.closed?.some((c) => c.row === at) === true
		? undefined
		: `${d.answer}#${previous ? "p" : ""}${String(at)}`;

/** The place of the row whose first cell is `first`. */
export const rowAt = (answer: Body, first: unknown) =>
	(answer.rows ?? []).findIndex((r) => JSON.stringify(r[0]) === JSON.stringify(first));

/** A drill's state from a tile's answer: the selection of the row whose first cell is `first`. */
export async function stateFor(
	viewer: string,
	widgetId: string,
	first: unknown,
	more: object = {},
	context?: unknown,
) {
	const answer = await tile(viewer, widgetId, context);
	const selection = ref(answer.drill, rowAt(answer, first));
	return {
		origin: { kind: "dashboard", dashboardId: "default:tasks", widgetId, picks: {} },
		execution: answer.drill?.execution ?? "",
		path: selection === null || selection === undefined ? [] : [selection],
		view: { by: "items" },
		...more,
	};
}

export const drill = (viewer: string, state: unknown, page?: object, context?: unknown) =>
	post("/dashboards/drill", viewer, { state, ...(page === undefined ? {} : { page }) }, context);

/** The path one step deeper: this answer's path plus the selection of its first row. */
export const deeperPath = (body: {
	state?: Record<string, unknown>;
	view?: { drill?: Parameters<typeof ref>[0] };
}) => [...((body.state?.path ?? []) as string[]), ref(body.view?.drill, 0)];

/** A tile answer's sealed execution, or a placeholder that will not open. */
export const executionOf = (answer: Body) => answer.drill?.execution ?? "x.y";
