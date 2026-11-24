import { type Doc, defineModel, type Viewer } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { answerSchemas } from "@derive-to/dashboards-core/schema";
import { PGlite } from "@electric-sql/pglite";
import { assert, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/**
 * A link drawn by someone who sees more: an admin sees every task, a member only their own. The
 * admin's link to a customer only the admin's rows hold must not show that customer, its value or
 * its rows to the member, with the summary or without it.
 */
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
			measures: {
				count: { kind: "count", merge: "sum" },
				customers: { kind: "count", distinct: "customer", merge: "none" },
			},
			dimensions: {
				customer: { kind: "string", column: "customer", collation: "binary" },
				status: { kind: "string", column: "status", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
			drill: { prefer: ["status"] },
			records: { order: [["createdAt", "desc"]], columns: ["status"] },
		},
	},
});

const doc = {
	specVersion: 1,
	meta: { title: "T" },
	tabs: [{ id: "main", title: "M", layout: [{ widget: "byCustomer", x: 0, y: 0, w: 6, h: 4 }] }],
	widgets: {
		customers: {
			kind: "number",
			title: "Customers",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.customers" }],
				},
			},
		},
		byCustomer: {
			kind: "bar",
			title: "By customer",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					dimensions: [{ id: "c", member: "task.customer" }],
				},
			},
		},
	},
	controls: [],
	scope: { bySource: {} },
} as const satisfies Doc;

const db = new PGlite();
const VIEWERS: Record<string, Viewer & { tenant: { org: string } }> = {
	admin: { id: "u1", tenant: { org: "a" }, roles: ["admin"] },
	member: { id: "u2", tenant: { org: "a" }, roles: [] },
};
const shared = {
	drill: true,
	model,
	viewer: (r: Request) => VIEWERS[r.headers.get("x-viewer") ?? ""] ?? null,
	access: { can: () => true },
	connections: {
		main: postgresConnection({
			run: async (t, p) => (await db.query<unknown[]>(t, [...p], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "t", document: doc }],
};
const dash = deriveDashboards(shared);

const post = async (path: string, viewer: string, body: unknown): Promise<string> => {
	const res = await dash.handler(
		new Request(`http://app.test/api/dashboards${path}`, {
			method: "POST",
			headers: { "x-viewer": viewer },
			body: JSON.stringify(body),
		}),
	);
	return res.text();
};

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE task (id text PRIMARY KEY, org_id text, owner text, customer text, status text, created_at timestamptz);
		INSERT INTO task VALUES ('t1','a','u1','Secret Merger Co','open','2026-11-01T10:00:00Z'),
			('t2','a','u2','Public Co','open','2026-11-01T10:00:00Z'),
			('t3','a','u2','Other Co','open','2026-11-01T10:00:00Z');`);
});

/** The admin's link to the customer only the admin's rows hold. */
async function adminLink() {
	const tile = JSON.parse(
		await post("/dashboards/tile", "admin", { dashboardId: "default:t", widgetId: "byCustomer" }),
	) as { rows: unknown[][]; drill: { execution: string; answer: string } };
	const at = tile.rows.findIndex((r) => r[0] === "Secret Merger Co");
	return {
		origin: { kind: "dashboard", dashboardId: "default:t", widgetId: "byCustomer", picks: {} },
		execution: tile.drill.execution,
		path: [`${tile.drill.answer}#${String(at)}`],
		view: { by: "items" },
	};
}

describe("a link drawn by a viewer who sees more", () => {
	it("shows the opener nothing of a group their row rule hides, with the summary or without it", async () => {
		const state = await adminLink();
		const withSummary = await post("/dashboards/drill", "member", { state });
		const without = await post("/dashboards/drill", "member", { state, summary: false });
		expect(withSummary).not.toContain("Secret Merger Co");
		expect(without).not.toContain("Secret Merger Co");
		expect(withSummary).toContain(`"omitted":true`);
	});

	it("regroups only the opener's visible rows and redacts the shared comparison receipt", async () => {
		const state = { ...(await adminLink()), view: { by: "comparison", member: "task.status" } };
		const response = await post("/dashboards/drill", "member", { state });
		expect(response).not.toContain("Secret Merger Co");
		const answer = answerSchemas["/dashboards/drill"].parse(JSON.parse(response));
		expect(answer.state.path).toEqual([]);
		expect(answer.view).toMatchObject({ by: "comparison", omitted: true, foreign: true });
		assert(answer.view.by === "comparison");
		expect(answer.view.answer.receipt).not.toHaveProperty("filter");
		expect(answer.view.answer.receipt).not.toHaveProperty("queryHash");
		const own = answerSchemas["/dashboards/drill"].parse(
			JSON.parse(await post("/dashboards/drill", "admin", { state })),
		);
		expect(own.view).not.toHaveProperty("foreign");
		assert(own.view.by === "comparison");
		expect(own.view.answer.receipt).toHaveProperty("queryHash");
	});

	it("still opens the group for the admin who drew it", async () => {
		const state = await adminLink();
		expect(await post("/dashboards/drill", "admin", { state })).toContain("Secret Merger Co");
	});
});

/** A viewer's distinct list of customers, one per page, from their own tile. */
async function customers(viewer: string, after?: string) {
	const tile = JSON.parse(
		await post("/dashboards/tile", viewer, { dashboardId: "default:t", widgetId: "customers" }),
	) as { drill: { execution: string; answer: string } };
	const state = {
		origin: { kind: "dashboard", dashboardId: "default:t", widgetId: "customers", picks: {} },
		execution: tile.drill.execution,
		path: [`${tile.drill.answer}#0`],
		view: { by: "items" },
	};
	const page = { limit: 1, ...(after === undefined ? {} : { after }) };
	return JSON.parse(await post("/dashboards/drill", viewer, { state, page })) as {
		view?: { next?: string };
		error?: { code: string };
	};
}

describe("a distinct list's cursor", () => {
	it("continues only the list of the viewer it was given to", async () => {
		const next = String((await customers("admin")).view?.next);
		expect(next).toMatch(/^[\w-]+\.[\w-]+$/u);
		expect((await customers("admin", next)).error).toBeUndefined();
		expect((await customers("member", next)).error?.code).toBe("CURSOR_INVALID");
	});
});

describe("a share after the data changed", () => {
	it("divides the count of now by the whole of now, not the whole the chart drew", async () => {
		const state = await adminLink();
		await db.exec(
			`INSERT INTO task VALUES ('t9','a','u1','Later Co','open','2026-11-02T10:00:00Z');`,
		);
		const body = JSON.parse(await post("/dashboards/drill", "admin", { state })) as {
			summary: { value: { v: string }; share?: { value: number; of: string } };
		};
		// One Secret Merger Co task of the four there are now (it was one of three when drawn).
		expect(body.summary.share).toEqual({ value: 0.25, of: "tile", total: { t: "int", v: "4" } });
	});
});

describe("a drill with the answer cache on", () => {
	it("reads live: rows added after the first read show on the next", async () => {
		const cached = deriveDashboards({ ...shared, cache: { ttl: 600 } });
		const ask = async (path: string, body: unknown) =>
			JSON.parse(
				await (
					await cached.handler(
						new Request(`http://app.test/api/dashboards${path}`, {
							method: "POST",
							headers: { "x-viewer": "admin" },
							body: JSON.stringify(body),
						}),
					)
				).text(),
			) as {
				rows: unknown[][];
				drill: { execution: string; answer: string };
				summary: { itemCount: { v: string } };
			};
		const tile = await ask("/dashboards/tile", {
			dashboardId: "default:t",
			widgetId: "byCustomer",
		});
		const at = tile.rows.findIndex((r) => r[0] === "Public Co");
		const state = {
			origin: { kind: "dashboard", dashboardId: "default:t", widgetId: "byCustomer", picks: {} },
			execution: tile.drill.execution,
			path: [`${tile.drill.answer}#${String(at)}`],
			view: { by: "items" },
		};
		const before = Number((await ask("/dashboards/drill", { state })).summary.itemCount.v);
		await db.exec(
			`INSERT INTO task VALUES ('t10','a','u2','Public Co','open','2026-11-02T10:00:00Z');`,
		);
		const after = Number((await ask("/dashboards/drill", { state })).summary.itemCount.v);
		expect(after).toBe(before + 1);
	});
});
