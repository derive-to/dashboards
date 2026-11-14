import { type Doc, defineModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { ref } from "./drill-fixture";

/**
 * "Last 30 days" against the 30 days before, in Los Angeles, across the November DST change:
 * the change Breakdown's "was" for each group is the count the Before drill lists for it.
 */
const model = defineModel({
	version: 1,
	sources: {
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			time: "at",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				team: { kind: "string", column: "team", collation: "binary", values: ["a", "b", "c"] },
				owner: { kind: "string", column: "owner", collation: "binary", values: ["x", "y"] },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});

const doc = {
	specVersion: 1,
	meta: { title: "T" },
	tabs: [{ id: "main", title: "M", layout: [] }],
	widgets: {
		total: {
			kind: "number",
			title: "Tasks",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					time: {
						dimension: "task.at",
						range: { last: 30, unit: "day", includeCurrent: true },
						compare: "previous_period",
					},
				},
			},
		},
	},
	controls: [],
	scope: { bySource: {} },
} as const satisfies Doc;

const db = new PGlite();
const dash = deriveDashboards({
	drill: true,
	model,
	viewer: () => ({ id: "u1" }),
	access: { can: () => true },
	connections: {
		main: postgresConnection({
			run: async (t, p) => (await db.query<unknown[]>(t, [...p], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "t", document: doc }],
	time: { timezone: "America/Los_Angeles" },
	now: () => new Date("2026-11-14T20:00:00Z"),
});

type Body = {
	rows?: unknown[][];
	drill?: { execution: string; answer: string; previous?: { answer: string } };
	compare?: { rows: unknown[][] };
	summary?: { itemCount?: { v: string } };
	view?: { answer?: { rows: unknown[][]; columns: { id: string }[] } };
};

const post = async (path: string, body: unknown): Promise<Body> => {
	const res = await dash.handler(
		new Request(`http://app.test/api/dashboards${path}`, {
			method: "POST",
			body: JSON.stringify(body),
		}),
	);
	return (await res.json()) as Body;
};

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	// A task every three hours from Sep 10 to Nov 14, teams and owners in turn.
	await db.exec(`CREATE TABLE task (id text PRIMARY KEY, team text, owner text, at timestamptz);
		INSERT INTO task SELECT 't' || i, (ARRAY['a','b','c'])[1 + i % 3], (ARRAY['x','y'])[1 + i % 2],
			timestamptz '2026-09-10T00:00:00Z' + i * interval '3 hours' FROM generate_series(0, 520) AS i;`);
});
afterAll(() => db.close());

const origin = { kind: "dashboard", dashboardId: "default:t", widgetId: "total", picks: {} };

/** Each owner's value in a Breakdown by owner, from the given path and column. */
async function byOwner(execution: string | undefined, path: string[], column: string) {
	const body = await post("/dashboards/drill", {
		state: { origin, execution, path, view: { by: "breakdown", member: "task.owner" } },
	});
	const ids = body.view?.answer?.columns.map((c) => c.id) ?? [];
	return Object.fromEntries(
		(body.view?.answer?.rows ?? [])
			.filter((r) => typeof r[0] === "string")
			.map((r) => [String(r[0]), r[ids.indexOf(column)]]),
	);
}

describe("a change Breakdown in a zone with a DST change", () => {
	it("says each owner was what the Before drill lists for them", async () => {
		const tile = await post("/dashboards/tile", { dashboardId: "default:t", widgetId: "total" });
		const execution = tile.drill?.execution;
		const was = await byOwner(execution, [], "c1");
		const before = await byOwner(execution, [String(ref(tile.drill?.previous, 0, true))], "m1");
		expect(Object.keys(was).toSorted()).toEqual(["x", "y"]);
		expect(was).toEqual(before);
	});
});
