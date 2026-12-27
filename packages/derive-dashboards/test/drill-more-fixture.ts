import type { Doc, Viewer } from "@derive-to/dashboards-core";
import { defineModel, shareOf } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { ref } from "./drill-fixture";

/**
 * Sales with no count measure and no field on their amounts or buyers, a ratio with a `where`,
 * a number with declared buckets, a tile with a comparison, and a source of 1,200 groups.
 */
const model = defineModel({
	version: 1,
	sources: {
		sale: {
			table: "sale",
			in: "main",
			key: ["id"],
			time: "at",
			measures: {
				revenue: {
					kind: "sum",
					of: "cents",
					numeric: { scale: 2, stored: "minor_units" },
					merge: "sum",
					label: "Revenue",
					unit: "USD",
				},
				buyers: { kind: "count", distinct: "buyer", merge: "none" },
				won: {
					kind: "count",
					where: { member: "sale.closedWon", op: "equals", values: [true] },
					merge: "sum",
					label: "Won",
				},
				deals: { kind: "count", merge: "sum" },
				winRate: { kind: "ratio", numerator: "won", denominator: "deals", merge: "none" },
			},
			dimensions: {
				region: { kind: "string", column: "region", collation: "binary" },
				closedWon: { kind: "boolean", column: "won" },
				protectedPlan: { kind: "boolean", column: "won" },
				qty: { kind: "number", column: "qty", buckets: [2, 5] },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
		hit: {
			table: "hit",
			in: "main",
			key: ["id"],
			measures: { hits: { kind: "count", merge: "sum" } },
			dimensions: {
				path: { kind: "string", column: "path", collation: "binary" },
				site: { kind: "string", column: "site", collation: "binary" },
				page: { kind: "string", column: "page", collation: "binary" },
			},
			drill: { prefer: ["path", "page"] },
		},
	},
});

const sale = (measure: string, more: object = {}) => ({
	kind: "aggregate" as const,
	source: "sale",
	measures: [{ id: "m", measure: `sale.${measure}` }],
	dimensions: [{ id: "r", member: "sale.region" }],
	...more,
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Sales" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {
		outcomes: {
			kind: "table",
			title: "Outcomes",
			queries: {
				main: sale("won", {
					measures: [
						{ id: "won", measure: "sale.won" },
						{ id: "deals", measure: "sale.deals" },
						{ id: "rate", measure: "sale.winRate" },
					],
					time: { dimension: "sale.at", range: { from: "2026-11-08", to: "2026-11-15" } },
				}),
			},
		},
		revenue: { kind: "bar", title: "Revenue", queries: { main: sale("revenue") } },
		buyers: { kind: "bar", title: "Buyers", queries: { main: sale("buyers") } },
		winRate: { kind: "bar", title: "Win rate", queries: { main: sale("winRate") } },
		share: {
			kind: "table",
			title: "Share of deals",
			queries: {
				main: sale("deals", { calc: [{ id: "c1", formula: shareOf("m"), format: "percent" }] }),
			},
		},
		weekly: {
			kind: "bar",
			title: "Revenue against the week before",
			queries: {
				main: sale("revenue", {
					time: {
						dimension: "sale.at",
						range: { from: "2026-11-08", to: "2026-11-15" },
						compare: "previous_period",
					},
				}),
			},
		},
		paths: {
			kind: "table",
			title: "Hits by path",
			queries: {
				main: {
					kind: "aggregate",
					source: "hit",
					measures: [{ id: "h", measure: "hit.hits" }],
					dimensions: [{ id: "p", member: "hit.path" }],
				},
			},
		},
		sites: {
			kind: "bar",
			title: "Hits by site",
			queries: {
				main: {
					kind: "aggregate",
					source: "hit",
					measures: [{ id: "h", measure: "hit.hits" }],
					dimensions: [{ id: "s", member: "hit.site" }],
				},
			},
		},
	},
	controls: [],
	scope: { bySource: {} },
};

const db = new PGlite();
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE sale (id text PRIMARY KEY, region text, buyer text, cents bigint, won boolean, qty int, at timestamptz);
		INSERT INTO sale VALUES
			('s1', 'north', 'b1', 150, true, 1, '2026-11-09T10:00:00Z'),
			('s2', 'north', 'b1', 275, false, 3, '2026-11-10T10:00:00Z'),
			('s3', 'north', 'b2', 1000, true, 7, '2026-11-11T10:00:00Z'),
			('s4', 'south', 'b3', 99, false, 2, '2026-11-12T10:00:00Z'),
			('s5', 'north', 'b4', 500, true, 4, '2026-11-02T10:00:00Z'),
			('s6', 'south', 'b5', 700, true, 6, '2026-11-03T10:00:00Z');
		CREATE TABLE hit (id text PRIMARY KEY, path text, site text, page text);
		INSERT INTO hit SELECT 'h' || i, '/p' || i, 'shop', 'https://shop.test/' || repeat('long-', 20) || i FROM generate_series(1, 1800) AS i;`);
});
afterAll(() => db.close());

const viewer: Viewer = { id: "p1" };
const dash = deriveDashboards({
	drill: true,
	model,
	viewer: () => viewer,
	access: {
		can: (_viewer, _action, resource) =>
			resource.kind !== "member" || resource.id !== "sale.protectedPlan",
	},
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "sales", document: doc }],
	now: () => new Date("2026-11-14T00:00:00Z"),
});

export type Body = Record<string, unknown> & {
	rows?: unknown[][];
	error?: { code: string; message: string };
	compare?: { rows: unknown[][] };
	drill?: {
		execution: string;
		answer: string;
		closed?: { row: number; code: string }[];
		previous?: { answer: string; closed?: { row: number; code: string }[] };
		reason?: string;
	};
	summary?: Record<string, unknown>;
	view?: Record<string, unknown> & {
		items?: { id: string; values: Record<string, unknown> }[];
		columns?: { member: string; label: string; type: string }[];
		offered?: { id: string; label: string }[];
		answer?: { rows: unknown[][]; columns: { id: string }[] };
		numerator?: Record<string, unknown>;
	};
};

export async function post(path: string, body: unknown): Promise<Body> {
	const response = await dash.handler(
		new Request(`http://app.test/api/dashboards${path}`, {
			method: "POST",
			body: JSON.stringify(body),
		}),
	);
	return (await response.json()) as Body;
}

export const tile = (widgetId: string) =>
	post("/dashboards/tile", { dashboardId: "default:sales", widgetId });

/** A tile's rows and their sealed answer: its own, or its comparison's. */
function rowsOf(t: Awaited<ReturnType<typeof tile>>, previous: boolean) {
	if (previous) return { rows: t.compare?.rows ?? [], sealed: t.drill?.previous };
	return { rows: t.rows ?? [], sealed: t.drill };
}

/** A drill's state from a widget's row whose first cell is `first`; `previous` takes it from the comparison. */
export async function open(
	widgetId: string,
	first: unknown,
	more: { view?: object; previous?: true; entry?: string } = {},
) {
	const t = await tile(widgetId);
	const { rows, sealed } = rowsOf(t, more.previous === true);
	const at = rows.findIndex((r) => JSON.stringify(r[0]) === JSON.stringify(first));
	const state = {
		origin: { kind: "dashboard", dashboardId: "default:sales", widgetId, picks: {} },
		execution: t.drill?.execution,
		...(more.entry === undefined ? {} : { entry: more.entry }),
		path: [ref(sealed, at, more.previous === true)],
		view: more.view ?? { by: "items" },
	};
	return post("/dashboards/drill", { state });
}
