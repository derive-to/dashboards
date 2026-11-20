import { type Doc, defineModel, type Viewer } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/**
 * The drill key rule, for a link another viewer drew: two worlds that differ only in rows the
 * opener cannot see (the name of the admin's top customer) give the opener the same answers, once
 * each request's own noise (times, durations, a token's random IV) is set aside. Not the name,
 * not a hash of a query holding it, not a token's length.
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
			},
			dimensions: {
				customer: { kind: "string", column: "customer", collation: "binary" },
				status: { kind: "string", column: "status", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
			records: { order: [["createdAt", "desc"]], columns: ["status", "customer"] },
		},
	},
});

const widget = (dims: unknown, extra: object) => ({
	kind: "bar",
	title: "W",
	queries: {
		main: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "n", measure: "task.count" }],
			dimensions: dims,
			...extra,
		},
	},
});

const doc = {
	specVersion: 1,
	meta: { title: "T" },
	tabs: [
		{
			id: "main",
			title: "M",
			layout: [
				{ widget: "qlimit", x: 0, y: 0, w: 6, h: 4 },
				{ widget: "dlimit", x: 6, y: 0, w: 6, h: 4 },
				{ widget: "pair", x: 0, y: 4, w: 6, h: 4 },
			],
		},
	],
	widgets: {
		qlimit: widget([{ id: "c", member: "task.customer" }], { limit: 1, other: true }),
		dlimit: widget([{ id: "c", member: "task.customer", limit: 1, other: true }], {}),
		pair: widget(
			[
				{ id: "c", member: "task.customer" },
				{ id: "s", member: "task.status" },
			],
			{ limit: 1, other: true },
		),
	},
	controls: [],
	scope: { bySource: {} },
} as unknown as Doc;

const VIEWERS: Record<string, Viewer & { tenant: { org: string } }> = {
	admin: { id: "u1", tenant: { org: "a" }, roles: ["admin"] },
	member: { id: "u2", tenant: { org: "a" }, roles: [] },
};

async function world(secret: string) {
	const db = new PGlite();
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE task (id text PRIMARY KEY, org_id text, owner text, customer text, status text, hours numeric, created_at timestamptz);
		INSERT INTO task VALUES ('t1','a','u1','${secret}','open',1,'2026-11-01T10:00:00Z'),
			('t1b','a','u1','${secret}','open',1,'2026-11-01T10:00:00Z'),
			('t1c','a','u1','${secret}','open',1,'2026-11-01T10:00:00Z'),
			('t2','a','u2','Public Co','open',2,'2026-11-01T10:00:00Z'),
			('t3','a','u2','Other Co','done',3,'2026-11-02T10:00:00Z');`);
	const dash = deriveDashboards({
		drill: true,
		secret: "s".repeat(32),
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
	const post = async (path: string, viewer: string, body: unknown): Promise<unknown> => {
		const res = await dash.handler(
			new Request(`http://app.test/api/dashboards${path}`, {
				method: "POST",
				headers: { "x-viewer": viewer },
				body: JSON.stringify(body),
			}),
		);
		return JSON.parse(await res.text());
	};
	return { post };
}

const VIEWS = [
	{ by: "items" },
	{ by: "breakdown" },
	{ by: "breakdown", member: "task.status" },
	{ by: "breakdown", member: "task.customer" },
	{ by: "trend" },
	{ by: "distinct", member: "task.customer" },
];

/** Each request's own noise set aside: times, durations, and a sealed token's bytes (its length kept). */
function mask(v: unknown): unknown {
	if (Array.isArray(v)) return v.map((x) => mask(x));
	if (typeof v === "string") {
		if (/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+(#\d+)?$/u.test(v)) return `<sealed len=${v.length}>`;
		if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/u.test(v)) return "<time>";
		return v;
	}
	if (typeof v !== "object" || v === null) return v;
	return Object.fromEntries(
		Object.entries(v).map(([k, x]) => [k, k === "durationMs" ? 0 : mask(x)]),
	);
}

/** Every answer the opener gets from the admin's Other link on one tile, by view, with and without the summary. */
async function tileAnswers(w: Awaited<ReturnType<typeof world>>, widgetId: string) {
	const tile = (await w.post("/dashboards/tile", "admin", {
		dashboardId: "default:t",
		widgetId,
	})) as { rows: unknown[][]; drill: { execution: string; answer: string } };
	// The Other row: a mark in a dimension cell, not a value.
	const at = tile.rows.findIndex((r) =>
		r.some((c) => typeof c === "object" && c !== null && !("v" in c)),
	);
	const origin = { kind: "dashboard", dashboardId: "default:t", widgetId, picks: {} };
	const path = [`${tile.drill.answer}#${String(at)}`];
	const asked = VIEWS.flatMap((view) =>
		[true, false].map(async (summary) => {
			const state = { origin, execution: tile.drill.execution, path, view };
			const answer = await w.post("/dashboards/drill", "member", {
				state,
				...(summary ? {} : { summary: false }),
			});
			return [`${widgetId}/${JSON.stringify(view)}/${String(summary)}`, answer] as const;
		}),
	);
	return Promise.all(asked);
}

async function openerAnswers(secret: string) {
	const w = await world(secret);
	const tiles = await Promise.all(["qlimit", "dlimit", "pair"].map((id) => tileAnswers(w, id)));
	return Object.fromEntries(tiles.flat());
}

describe("a link another viewer drew, opened by someone the hidden rows are hidden from", () => {
	it("answers the same whatever those rows hold", async () => {
		const [a, b, c] = await Promise.all(
			["Secret Merger Co", "Quiet Takeover X", "Zz"].map((name) => openerAnswers(name)),
		);
		const text = JSON.stringify(a);
		expect(text).not.toContain("Secret Merger Co");
		expect(mask(b)).toEqual(mask(a));
		expect(mask(c)).toEqual(mask(a));
		// Not vacuous: the opener is answered, not refused, so the equality is of real answers.
		const items = a?.[`qlimit/${JSON.stringify({ by: "items" })}/true`] as {
			error?: unknown;
			view?: { items?: unknown[] };
		};
		expect(items.error).toBeUndefined();
		expect(items.view?.items?.length).toBeGreaterThan(0);
	}, 60_000);
});
