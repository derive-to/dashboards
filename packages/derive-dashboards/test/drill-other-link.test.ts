import { type Doc, defineModel, type Viewer } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/**
 * An admin's top customer is one only the admin's rows hold. The admin clicks Other (every
 * customer but that one) and shares the link: a member opening it must never read that
 * customer's name, from the breadcrumb, a receipt or anywhere else in the answer.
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
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				customer: { kind: "string", column: "customer", collation: "binary" },
				status: { kind: "string", column: "status", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
			records: { order: [["createdAt", "desc"]], columns: ["status"] },
		},
	},
});

const doc = {
	specVersion: 1,
	meta: { title: "T" },
	tabs: [{ id: "main", title: "M", layout: [{ widget: "byCustomer", x: 0, y: 0, w: 6, h: 4 }] }],
	widgets: {
		byCustomer: {
			kind: "bar",
			title: "By customer",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					dimensions: [{ id: "c", member: "task.customer" }],
					limit: 1,
					other: true,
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
const dash = deriveDashboards({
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
});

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
			('t1b','a','u1','Secret Merger Co','open','2026-11-01T10:00:00Z'),
			('t2','a','u2','Public Co','open','2026-11-01T10:00:00Z'),
			('t3','a','u2','Other Co','open','2026-11-01T10:00:00Z');`);
});

/** The admin's link to Other on the top-1 chart. */
async function otherLink(view: object) {
	const tile = JSON.parse(
		await post("/dashboards/tile", "admin", { dashboardId: "default:t", widgetId: "byCustomer" }),
	) as { rows: unknown[][]; drill: { execution: string; answer: string } };
	const at = tile.rows.findIndex((r) => typeof r[0] === "object" && r[0] !== null);
	return {
		origin: { kind: "dashboard", dashboardId: "default:t", widgetId: "byCustomer", picks: {} },
		execution: tile.drill.execution,
		path: [`${tile.drill.answer}#${String(at)}`],
		view,
	};
}

describe("an Other link opened by a viewer who sees less", () => {
	it("names no group it leaves out, in Items or a Breakdown", async () => {
		const views = [{ by: "items" }, { by: "breakdown", member: "task.status" }];
		const answers = await Promise.all(
			views.map(async (view) =>
				post("/dashboards/drill", "member", { state: await otherLink(view) }),
			),
		);
		for (const answer of answers) expect(answer).not.toContain("Secret Merger Co");
	});

	it("still states its filter to the admin who drew it", async () => {
		const answer = await post("/dashboards/drill", "admin", {
			state: await otherLink({ by: "items" }),
		});
		expect(answer).toContain("Secret Merger Co");
	});
});
