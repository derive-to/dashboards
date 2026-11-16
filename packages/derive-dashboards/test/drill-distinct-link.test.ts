import { type Doc, defineModel, type Viewer } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";

/**
 * Active users from events: each distinct user links to that person's page only for a viewer who
 * may list people. Another viewer sees the user ids, as plain values, with no person and no link.
 */
const model = defineModel({
	version: 1,
	sources: {
		person: {
			table: "person",
			in: "main",
			key: ["id"],
			// An admin sees every person; anyone else, only their own row.
			policy: {
				rules: [
					{ when: { roles: ["admin"] }, allow: "all" },
					{ allow: { column: "id", op: "equals", viewer: "id" } },
				],
			},
			measures: {},
			dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
		},
		event: {
			table: "event",
			in: "main",
			key: ["id"],
			joins: { user: { to: "person", on: [["user_id", "id"]], relationship: "many_to_one" } },
			// Every event is shown; a person's row follows the person's own rules.
			acknowledgeOpenPolicy: true,
			measures: { users: { kind: "count", distinct: "user_id", merge: "none" } },
			dimensions: { userId: { kind: "string", column: "user_id", collation: "binary" } },
		},
	},
});

const doc = {
	specVersion: 1,
	meta: { title: "T" },
	tabs: [{ id: "main", title: "M", layout: [] }],
	widgets: {
		users: {
			kind: "number",
			title: "Users",
			queries: {
				main: {
					kind: "aggregate",
					source: "event",
					measures: [{ id: "n", measure: "event.users" }],
				},
			},
		},
	},
	controls: [],
	scope: { bySource: {} },
} as const satisfies Doc;

const db = new PGlite();
const VIEWERS: Record<string, Viewer> = {
	full: { id: "u1", roles: ["admin"] },
	narrow: { id: "u2", roles: ["admin"] },
	sourceless: { id: "u3", roles: ["admin"] },
	self: { id: "p1" },
};
const dash = deriveDashboards({
	drill: true,
	model,
	viewer: (r: Request) => VIEWERS[r.headers.get("x-viewer") ?? ""] ?? null,
	// The narrow viewer may not list people's rows; the sourceless one may, but not view the source.
	access: {
		can: (viewer, _verb, resource) =>
			!(viewer.id === "u2" && resource.kind === "records" && resource.source === "person") &&
			!(viewer.id === "u3" && resource.kind === "source" && resource.id === "person"),
	},
	connections: {
		main: postgresConnection({
			run: async (t, p) => (await db.query<unknown[]>(t, [...p], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "t", document: doc }],
	itemLinks: { person: "/people/{id}" },
});

type Item = { source: string; key?: unknown; link?: string };

async function usersOf(viewer: string): Promise<Item[]> {
	const post = async (path: string, body: unknown) =>
		(await (
			await dash.handler(
				new Request(`http://app.test/api/dashboards${path}`, {
					method: "POST",
					headers: { "x-viewer": viewer },
					body: JSON.stringify(body),
				}),
			)
		).json()) as {
			drill: { execution: string; answer: string };
			view: { items: Item[] };
		};
	const tile = await post("/dashboards/tile", { dashboardId: "default:t", widgetId: "users" });
	const origin = { kind: "dashboard", dashboardId: "default:t", widgetId: "users", picks: {} };
	const state = {
		origin,
		execution: tile.drill.execution,
		path: [`${tile.drill.answer}#0`],
		view: { by: "items" },
	};
	return (await post("/dashboards/drill", { state })).view.items;
}

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE person (id text PRIMARY KEY, name text);
		INSERT INTO person VALUES ('p1', 'Ada'), ('p2', 'Grace');
		CREATE TABLE event (id text PRIMARY KEY, user_id text);
		INSERT INTO event VALUES ('e1', 'p1'), ('e2', 'p1'), ('e3', 'p2');`);
});
afterAll(() => db.close());

describe("a distinct value of a join's key", () => {
	it("links to its row for a viewer who may list that source, and is a plain value otherwise", async () => {
		const full = await usersOf("full");
		expect(full.map((i) => [i.source, i.link])).toEqual([
			["person", "/people/p1"],
			["person", "/people/p2"],
		]);
		const narrow = await usersOf("narrow");
		expect(narrow.map((i) => [i.source, i.link, i.key])).toEqual([
			["event", undefined, undefined],
			["event", undefined, undefined],
		]);
	});

	it("is a plain value for a viewer who may list people's rows but not view the source", async () => {
		const sourceless = await usersOf("sourceless");
		expect(sourceless.map((i) => [i.source, i.link, i.key])).toEqual([
			["event", undefined, undefined],
			["event", undefined, undefined],
		]);
	});

	it("links only to the rows the viewer's own row rules let them see", async () => {
		// p1 sees their own person row, not p2's: p2 stays a plain value.
		const self = await usersOf("self");
		expect(self.map((i) => [i.source, i.link])).toEqual([
			["person", "/people/p1"],
			["event", undefined],
		]);
	});
});
