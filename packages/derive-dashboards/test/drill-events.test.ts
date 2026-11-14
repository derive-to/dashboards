import type { Doc, Viewer } from "@derive-to/dashboards-core";
import { defineModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { ref } from "./drill-fixture";

/**
 * A second shape: product usage events, by tenant, with no count among their lines. A sum's
 * items carry its field and add up to it exactly; an average's are its rows with a value,
 * highest first; a distinct count lists its distinct values; a ratio lists its denominator's rows.
 */

const model = defineModel({
	version: 1,
	tenant: { keys: ["workspace"] },
	sources: {
		event: {
			table: "event",
			in: "main",
			key: ["id"],
			time: "at",
			tenant: { columns: { workspace: "ws" } },
			policy: "all",
			noun: { one: "event", other: "events" },
			measures: {
				events: { kind: "count", merge: "sum" },
				spend: {
					kind: "sum",
					of: "cents",
					numeric: { scale: 2, stored: "minor_units" },
					merge: "sum",
				},
				latency: { kind: "avg", of: "ms", numeric: "float", merge: "none" },
				users: { kind: "count", distinct: "user_id", merge: "none" },
				errors: {
					kind: "count",
					where: { member: "event.ok", op: "equals", values: [false] },
					merge: "sum",
				},
				errorRate: { kind: "ratio", numerator: "errors", denominator: "events", merge: "none" },
			},
			dimensions: {
				feature: { kind: "string", column: "feature", collation: "binary" },
				user: { kind: "string", column: "user_id", collation: "binary" },
				cents: { kind: "number", column: "cents" },
				ms: { kind: "number", column: "ms" },
				ok: { kind: "boolean", column: "ok" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});

const q = (measure: string) => ({
	kind: "aggregate" as const,
	source: "event",
	measures: [{ id: "m", measure: `event.${measure}` }],
	dimensions: [{ id: "f", member: "event.feature" }],
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Usage" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: Object.fromEntries(
		["spend", "latency", "users", "errorRate"].map((m) => [
			m,
			{ kind: "bar", title: m, queries: { main: q(m) } },
		]),
	),
	controls: [],
	scope: { bySource: {} },
};

const db = new PGlite();
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE event (id text PRIMARY KEY, ws text, feature text, user_id text, cents bigint, ms double precision, ok boolean, at timestamptz);
		INSERT INTO event VALUES
			('e1', 'w', 'search', 'u1', 150, 120, true, '2026-11-01T10:00:00Z'),
			('e2', 'w', 'search', 'u1', 275, NULL, false, '2026-11-02T10:00:00Z'),
			('e3', 'w', 'search', 'u2', 10, 300, true, '2026-11-03T10:00:00Z'),
			('e4', 'w', 'export', 'u3', 99, 50, false, '2026-11-03T10:00:00Z'),
			('e5', 'x', 'search', 'u9', 1000, 1, true, '2026-11-03T10:00:00Z');`);
});
afterAll(() => db.close());

const viewer: Viewer & { tenant: { workspace: string } } = { id: "p1", tenant: { workspace: "w" } };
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
	dashboards: [{ key: "usage", document: doc }],
});

type Item = { id: string; values: Record<string, unknown> };
type Body = {
	rows: unknown[][];
	drill: { execution: string; answer: string; closed?: { row: number }[] };
	summary: Record<string, unknown>;
	view: { items: Item[]; value?: string; sort: string };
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

/** The items behind the "search" bar of a widget. */
async function searchItems(widgetId: string) {
	const tile = await post("/dashboards/tile", { dashboardId: "default:usage", widgetId });
	const at = tile.rows.findIndex((r) => r[0] === "search");
	const state = {
		origin: { kind: "dashboard", dashboardId: "default:usage", widgetId, picks: {} },
		execution: tile.drill.execution,
		path: [ref(tile.drill, at)],
		view: { by: "items" },
	};
	return post("/dashboards/drill", { state });
}

const ids = (b: Body) => b.view.items.map((i) => i.id);

describe("drilling an event source, one kind of line at a time", () => {
	it("a sum: its rows with the summed field, which adds up to the value exactly", async () => {
		const b = await searchItems("spend");
		expect(b.summary).toMatchObject({
			value: { t: "decimal", v: "4.35" },
			semantics: "rows",
			noun: { other: "events" },
		});
		expect(b.view.value).toBe("event.cents");
		const total = b.view.items.reduce((n, i) => n + Number(i.values["event.cents"]), 0);
		expect(total).toBe(435);
	});

	it("an average: only the rows with a value, highest first", async () => {
		const b = await searchItems("latency");
		expect(b.summary["semantics"]).toBe("non-null");
		expect(b.view.sort).toBe("value");
		expect(ids(b)).toEqual(["e3", "e1"]);
	});

	it("a distinct count: its distinct values, each with its rows, and the rows counted apart", async () => {
		const b = await searchItems("users");
		expect(b.summary).toMatchObject({
			value: { t: "int", v: "2" },
			itemCount: { t: "int", v: "3" },
			semantics: "distinct",
		});
		expect(b.view.items.map((i) => [i.values["event.user"], i.values["count"]])).toEqual([
			["u1", { t: "int", v: "2" }],
			["u2", { t: "int", v: "1" }],
		]);
	});

	it("a ratio: its denominator's rows, every one of the bar's, never another tenant's", async () => {
		const b = await searchItems("errorRate");
		expect(b.summary["semantics"]).toBe("ratio");
		expect(ids(b).toSorted()).toEqual(["e1", "e2", "e3"]);
	});
});
