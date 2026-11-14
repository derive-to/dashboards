import type { Doc, Resource, Viewer } from "@derive-to/dashboards-core";
import { defineModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/**
 * A drill can only narrow: its steps are values the server turns into filters, checked against
 * the tile, and ANDed onto the tile's own composed query. These are the ways a client might try
 * to read more than the tile shows, each refused or narrowed to nothing.
 */

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		team: {
			table: "team",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
		},
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			drill: { prefer: ["team", "priority"] },
			joins: { team: { to: "team", on: [["team_id", "id"]], relationship: "many_to_one" } },
			measures: {
				count: { kind: "count", merge: "sum", label: "Tasks" },
				owners: { kind: "count", distinct: "owner", merge: "none" },
				open: {
					kind: "count",
					where: { member: "task.status", op: "notEquals", values: ["done"] },
					merge: "sum",
				},
			},
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				priority: { kind: "string", column: "priority", collation: "binary" },
				title: { kind: "string", column: "title", collation: "binary" },
				owner: { kind: "string", column: "owner", collation: "binary", sensitive: true },
				body: { kind: "string", column: "body", collation: "binary", drill: false },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
		},
	},
});

const query = (more: object) => ({
	kind: "aggregate" as const,
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
	...more,
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Tasks" },
	tabs: [{ id: "main", title: "Main", layout: [{ widget: "byStatus", x: 0, y: 0, w: 6, h: 4 }] }],
	widgets: {
		byStatus: {
			kind: "bar",
			title: "By status",
			queries: { main: query({ dimensions: [{ id: "s", member: "task.status" }] }) },
		},
		top: {
			kind: "bar",
			title: "Top status",
			queries: {
				main: query({ dimensions: [{ id: "s", member: "task.status" }], limit: 1, other: true }),
			},
		},
		two: {
			kind: "table",
			title: "Two lines",
			queries: {
				main: {
					...query({ dimensions: [{ id: "s", member: "task.status" }] }),
					measures: [
						{ id: "n", measure: "task.count" },
						{ id: "o", measure: "task.owners" },
					],
				},
			},
		},
		perDay: {
			kind: "line",
			title: "Per day",
			queries: {
				main: query({
					time: {
						dimension: "task.createdAt",
						grain: "day",
						range: { from: "2026-11-01", to: "2026-11-05" },
					},
				}),
			},
		},
	},
	controls: [],
	scope: { bySource: {} },
};

const db = new PGlite();
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE team (id text PRIMARY KEY, org_id text, name text);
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
};

const dash = deriveDashboards({
	model,
	viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	access: {
		can: (v: Viewer, _verb: string, r: Resource) =>
			!(v.id === "u3" && r.kind === "member" && r.id === "task.priority"),
	},
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "tasks", document: doc }],
});

type Answer = {
	status: number;
	body: {
		error?: { code: string };
		count?: unknown;
		share?: number;
		offered?: { id: string }[];
		items?: { key: Record<string, unknown>; values: Record<string, unknown> }[];
		columns?: { member?: string; id?: string }[];
		next?: string;
		member?: string;
	};
};

async function drill(viewer: string, body: object): Promise<Answer> {
	const response = await dash.handler(
		new Request("http://app.test/api/dashboards/dashboards/drill", {
			method: "POST",
			headers: { "x-viewer": viewer },
			body: JSON.stringify({ dashboardId: "default:tasks", widgetId: "byStatus", ...body }),
		}),
	);
	return { status: response.status, body: (await response.json()) as Answer["body"] };
}

const open = { steps: [{ group: [{ member: "task.status", value: "open" }] }] };
const breakdown = { by: "breakdown" };
const items = { by: "items" };

describe("a drill into a bar", () => {
	it("breaks down by the first preferred field, counts as the mark, and lists its items", async () => {
		const answer = await drill("a", { drill: open, view: breakdown });
		expect(answer.body).toMatchObject({
			member: "task.team.name",
			count: { t: "int", v: "2" },
			share: 0.5,
		});
		expect(answer.body.offered?.map((f) => f.id)).toEqual([
			"task.team.name",
			"task.priority",
			"task.title",
		]);
		const listed = await drill("a", { drill: open, view: items });
		expect(listed.body.items?.length).toBe(2);
		expect(listed.body.items?.map((i) => i.key)).toEqual([{ id: "t2" }, { id: "t1" }]);
		expect(listed.body).toMatchObject({ count: 2, source: "task" });
	});

	it("without records columns, lists text fields then the time field, less what the path fixes", async () => {
		const listed = await drill("a", { drill: open, view: items });
		expect(listed.body.columns?.map((c) => c.member)).toEqual([
			"task.priority",
			"task.title",
			"task.createdAt",
		]);
	});

	it("drills Other as the rows not in the kept groups, and a time point as its day", async () => {
		const other = await drill("a", {
			widgetId: "top",
			drill: { steps: [{ other: { members: ["task.status"], kept: [["open"]] } }] },
			view: items,
		});
		expect(other.body.items?.map((i) => i.key["id"]).toSorted()).toEqual(["t3", "t4"]);
		const day = await drill("a", {
			widgetId: "perDay",
			drill: {
				steps: [{ bucket: { member: "task.createdAt", from: "2026-11-03", to: "2026-11-04" } }],
			},
			view: items,
		});
		expect(day.body.items?.map((i) => i.key["id"]).toSorted()).toEqual(["t3", "t4"]);
	});
});

describe("a drill can only narrow", () => {
	it("never reads another tenant's rows, even when it names their value", async () => {
		const theirs = await drill("a", {
			drill: { steps: [{ group: [{ member: "task.team.name", value: "Theirs" }] }] },
			view: items,
		});
		expect(theirs.body.items).toEqual([]);
		const b = await drill("b", { drill: open, view: items });
		expect(b.body.items?.map((i) => i.key)).toEqual([{ id: "t9" }]);
	});

	it("refuses a field the tile neither groups by nor can be broken down by", async () => {
		for (const member of ["task.body", "task.owner", "task.nothing", "team.name"]) {
			const refused = await drill("a", {
				drill: { steps: [{ group: [{ member, value: "x" }] }] },
				view: items,
			});
			expect(refused, member).toMatchObject({
				status: 400,
				body: { error: { code: "DRILL_INVALID" } },
			});
		}
		const sensitive = await drill("a", {
			drill: open,
			view: { by: "breakdown", member: "task.owner" },
		});
		expect(sensitive.body.error?.code).toBe("DRILL_INVALID");
	});

	it("refuses a path longer than eight steps, and a window that is not one", async () => {
		const steps = Array.from({ length: 9 }, () => open.steps[0]);
		expect((await drill("a", { drill: { steps }, view: items })).status).toBe(400);
		const backwards = {
			bucket: { member: "task.createdAt", from: "2026-11-04", to: "2026-11-03" },
		};
		const refused = await drill("a", {
			widgetId: "perDay",
			drill: { steps: [backwards] },
			view: items,
		});
		expect(refused.body.error?.code).toBe("DRILL_INVALID");
	});

	it("binds an items cursor to its drill: another group's page does not open with it", async () => {
		const first = await drill("a", { drill: open, view: { by: "items", limit: 1 } });
		expect(first.body.next).toBeTypeOf("string");
		const done = { steps: [{ group: [{ member: "task.status", value: "done" }] }] };
		const forged = await drill("a", { drill: done, view: { by: "items", after: first.body.next } });
		expect(forged).toMatchObject({ status: 400, body: { error: { code: "CURSOR_INVALID" } } });
		const next = await drill("a", {
			drill: open,
			view: { by: "items", limit: 1, after: first.body.next },
		});
		expect(next.body.items?.map((i) => i.key)).toEqual([{ id: "t1" }]);
	});
});

describe("a drill names its line and reads only fields the viewer may read", () => {
	it("asks a tile of more than one line which was clicked, and lists no items of a distinct count", async () => {
		const unnamed = await drill("a", { widgetId: "two", drill: open, view: items });
		expect(unnamed.body.error?.code).toBe("DRILL_INVALID");
		const distinct = await drill("a", {
			widgetId: "two",
			drill: { ...open, measure: "m2" },
			view: items,
		});
		expect(distinct.body.error?.code).toBe("ITEMS_OFF");
		const grouped = await drill("a", {
			widgetId: "two",
			drill: { ...open, measure: "m2" },
			view: breakdown,
		});
		expect(grouped.body).toMatchObject({ itemsOff: "distinct", count: { t: "int", v: "2" } });
	});

	it("offers no field the viewer may not read, and refuses a step on one", async () => {
		const offered = await drill("n", { drill: open, view: breakdown });
		expect(offered.body.offered?.map((f) => f.id)).toEqual(["task.team.name", "task.title"]);
		const step = { group: [{ member: "task.priority", value: "high" }] };
		const refused = await drill("n", { drill: { steps: [...open.steps, step] }, view: items });
		expect(refused).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
	});

	it("drills a free query as it drills a tile", async () => {
		const response = await dash.handler(
			new Request("http://app.test/api/dashboards/query/drill", {
				method: "POST",
				headers: { "x-viewer": "a" },
				body: JSON.stringify({
					query: {
						...query({ dimensions: [{ id: "d1", member: "task.status" }] }),
						measures: [{ id: "m1", measure: "task.count" }],
					},
					drill: open,
					view: items,
				}),
			}),
		);
		const body = (await response.json()) as Answer["body"];
		expect(body.items?.map((i) => i.key)).toEqual([{ id: "t2" }, { id: "t1" }]);
	});
});
