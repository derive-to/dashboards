/**
 * A row grouped by a time field read whole (a list of the newest tickets, each with when it was
 * opened) holds a moment. Opened, its breadcrumb says which of its values is one, so the page
 * writes it as a date and time in the dashboard's zone and never as the text it was sent in.
 */
import { type Doc, defineModel, type ViewerFor } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { call } from "./fixture";

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {},
	sources: {
		ticket: {
			table: "mticket",
			in: "main",
			key: ["id"],
			time: "openedAt",
			tenant: { columns: { org: "org_id" } },
			policy: { rules: [{ allow: "all" }] },
			measures: { count: { kind: "count", merge: "sum", label: "Tickets" } },
			dimensions: {
				subject: { kind: "string", column: "subject", collation: "binary" },
				openedAt: { kind: "time", column: "opened_at", storage: "timestamptz", label: "Opened" },
			},
		},
	},
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Support" },
	tabs: [{ id: "main", title: "Overview", layout: [{ widget: "newest", x: 0, y: 0, w: 6, h: 4 }] }],
	widgets: {
		newest: {
			kind: "list",
			title: "Newest",
			queries: {
				main: {
					kind: "aggregate",
					source: "ticket",
					measures: [{ id: "n", measure: "ticket.count" }],
					dimensions: [
						{ id: "subject", member: "ticket.subject" },
						{ id: "opened", member: "ticket.openedAt" },
					],
					order: [{ id: "newest", by: "opened", dir: "desc" }],
				},
			},
			display: { title: "subject", meta: "opened" },
		},
	},
	controls: [],
	scope: { bySource: {} },
};

const VIEWERS: Record<string, ViewerFor<typeof model>> = {
	admin: { id: "u1", tenant: { org: "a" }, roles: ["admin"] },
};

const db = new PGlite();
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE mticket (id text PRIMARY KEY, org_id text, subject text, opened_at timestamptz);
		INSERT INTO mticket VALUES
			('t1', 'a', 'Cannot reset my password', '2026-11-28T21:08:26Z'),
			('t2', 'a', 'Charged twice', '2026-11-27T09:30:00Z');`);
});
afterAll(() => db.close());

const dash = deriveDashboards({
	model,
	viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	access: { can: () => true },
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "support", document: doc }],
	trustedOrigins: ["https://app.example"],
});
const handler = (r: Request) => dash.handler(r);
const dashboardId = "default:support";
const origin = { kind: "dashboard", dashboardId, widgetId: "newest", picks: {} };

type Tile = { rows: unknown[][]; drill: { execution: string; answer: string } };
type Part = { label: string; value: unknown; kind?: string; instant?: true };

async function tile(): Promise<Tile> {
	const read = await call(
		"/dashboards/tile",
		"admin",
		{ dashboardId, widgetId: "newest" },
		{ handler },
	);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test reads the tile's own shape
	return read.body as unknown as Tile;
}

/** The drill of the tile's first row, opened on the line `entry`. */
async function open(entry: string) {
	const drawn = await tile();
	return call(
		"/dashboards/drill",
		"admin",
		{
			state: {
				origin,
				execution: drawn.drill.execution,
				path: [`${drawn.drill.answer}#0`],
				entry,
				view: { by: "items" },
			},
		},
		{ handler },
	);
}

describe("a row that holds a moment", () => {
	it("says so in its breadcrumb, of that value alone", async () => {
		const drawn = await tile();
		const opened = await open("m1");
		expect(opened.status).toBe(200);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test reads the answer's own shape
		const [crumb] = (opened.body as unknown as { path: { parts: Part[] }[] }).path;
		// The moment is the row's own cell, as the database wrote it: text for the page to read.
		expect(crumb?.parts).toEqual([
			{ label: "Subject", value: "Cannot reset my password", kind: "group" },
			{ label: "Opened", value: drawn.rows[0]?.[1], kind: "group", instant: true },
		]);
		expect(Date.parse(String(drawn.rows[0]?.[1]))).toBe(Date.parse("2026-11-28T21:08:26Z"));
	});

	// A drill is into a value of the row. The page sends the tile's line; a field of the row is
	// not one, and is refused as any wrong input is.
	it("opens on a line of the tile, never on one of the row's own fields", async () => {
		const refused = await open("d2");
		expect(refused.status).toBe(400);
	});
});
