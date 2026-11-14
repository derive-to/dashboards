import type { Doc, Viewer } from "@derive-to/dashboards-core";
import { defineModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { ref } from "./drill-fixture";

/**
 * A third shape: an app of one tenant (no tenant keys), a source reached through a one-row
 * join, a ci field, and every records hint: a title, a badge with tones, a noun, a hidden key.
 * Its drill reads as its hints say, with nothing set up beyond them.
 */

const model = defineModel({
	version: 1,
	sources: {
		account: {
			table: "account",
			in: "main",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { region: { kind: "string", column: "region", collation: "ci" } },
		},
		order: {
			table: "orders",
			in: "main",
			key: ["id"],
			time: "placedAt",
			noun: { one: "order", other: "orders" },
			records: {
				columns: ["reference", "stage", "placedAt"],
				order: [["placedAt", "desc"]],
				title: "reference",
				key: "hide",
			},
			joins: {
				account: { to: "account", on: [["account_id", "id"]], relationship: "many_to_one" },
			},
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				reference: { kind: "string", column: "reference", collation: "binary" },
				stage: {
					kind: "string",
					column: "stage",
					collation: "binary",
					values: ["open", "won", "lost"],
					tones: { won: "positive", lost: "negative" },
				},
				placedAt: { kind: "time", column: "placed_at", storage: "timestamptz" },
			},
		},
	},
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Orders" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {
		byRegion: {
			kind: "bar",
			title: "Orders by region",
			queries: {
				main: {
					kind: "aggregate",
					source: "order",
					measures: [{ id: "n", measure: "order.count" }],
					dimensions: [{ id: "r", member: "order.account.region" }],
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
	await db.exec(`CREATE TABLE account (id text PRIMARY KEY, region text);
		CREATE TABLE orders (id text PRIMARY KEY, account_id text, reference text, stage text, placed_at timestamptz);
		INSERT INTO account VALUES ('a1', 'North'), ('a2', 'NORTH'), ('a3', 'South');
		INSERT INTO orders VALUES
			('o1', 'a1', 'R-1', 'won', '2026-11-01T10:00:00Z'),
			('o2', 'a2', 'R-2', 'open', '2026-11-02T10:00:00Z'),
			('o3', 'a3', 'R-3', 'lost', '2026-11-03T10:00:00Z'),
			('o4', NULL, 'R-4', 'open', '2026-11-04T10:00:00Z');`);
});
afterAll(() => db.close());

const viewer: Viewer = { id: "p1" };
const dash = deriveDashboards({
	drill: true,
	model,
	viewer: () => viewer,
	access: { can: () => true },
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "orders", document: doc }],
});

type Body = {
	rows: unknown[][];
	drill: { execution: string; answer: string; closed?: { row: number }[] };
	summary: Record<string, unknown>;
	view: {
		items: { id: string; key?: unknown; values: Record<string, unknown> }[];
		title?: string;
		badge?: unknown;
	};
};

async function post(path: string, body: unknown): Promise<Body> {
	const response = await dash.handler(
		new Request(`http://app.test/api/dashboards${path}`, {
			method: "POST",
			body: JSON.stringify(body),
		}),
	);
	return (await response.json()) as Body;
}

async function itemsOf(first: unknown) {
	const tile = await post("/dashboards/tile", {
		dashboardId: "default:orders",
		widgetId: "byRegion",
	});
	const at = tile.rows.findIndex(
		(r) => JSON.stringify(r[0]).toLowerCase() === JSON.stringify(first).toLowerCase(),
	);
	const state = {
		origin: { kind: "dashboard", dashboardId: "default:orders", widgetId: "byRegion", picks: {} },
		execution: tile.drill.execution,
		path: [ref(tile.drill, at)],
		view: { by: "items" },
	};
	return post("/dashboards/drill", { state });
}

describe("drilling an app of one tenant", () => {
	it("drills a field without case through a join: both spellings, as the bar grouped them", async () => {
		const b = await itemsOf("north");
		expect(
			b.view.items
				.map((i) => String(i.values["order.reference"]))
				.toSorted((x, y) => x.localeCompare(y)),
		).toEqual(["R-1", "R-2"]);
		expect(b.summary).toMatchObject({
			itemCount: { t: "int", v: "2" },
			noun: { one: "order", other: "orders" },
		});
	});

	it("drills the rows with no joined row as not set", async () => {
		const b = await itemsOf(null);
		expect(b.view.items.map((i) => i.values["order.reference"])).toEqual(["R-4"]);
	});

	it("reads as its hints say: the title, the badge and its tones, and no key when it is hidden", async () => {
		const b = await itemsOf("south");
		expect(b.view).toMatchObject({
			title: "order.reference",
			badge: { member: "order.stage", tones: { won: "positive", lost: "negative" } },
		});
		const [item] = b.view.items;
		expect(item?.key).toBeUndefined();
		expect(item?.id).toMatch(/^[\w-]{22}$/u);
	});
});
