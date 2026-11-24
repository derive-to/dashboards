/**
 * A dimension named by a dimension one join away: ids kept on the row, names kept in a table of
 * their own (plans, segments, projects). Answers, value lists and drills show the names, read
 * under the viewer's tenant on both sides of the join; a tile that does not show the names never
 * reads the other table.
 */
import {
	type DashOptions,
	type Doc,
	defineModel,
	type ViewerFor,
	validateModel,
} from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { call } from "./fixture";

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {},
	sources: {
		task: {
			table: "jtask",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			joins: {
				project: {
					to: "project",
					on: [
						["org_id", "org_id"],
						["project_id", "id"],
					],
					relationship: "many_to_one",
				},
			},
			measures: { count: { kind: "count", merge: "sum", label: "Tasks" } },
			dimensions: {
				projectId: {
					kind: "string",
					column: "project_id",
					collation: "binary",
					label: "Project",
					shownAs: "project.name",
				},
			},
		},
		project: {
			table: "jproject",
			in: "main",
			key: ["org_id", "id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				name: { kind: "string", column: "name", collation: "binary", label: "Project name" },
			},
		},
	},
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Tasks" },
	tabs: [
		{ id: "main", title: "Overview", layout: [{ widget: "byProject", x: 0, y: 0, w: 6, h: 4 }] },
	],
	widgets: {
		byProject: {
			kind: "bar",
			title: "By project",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					dimensions: [{ id: "p", member: "task.projectId" }],
				},
			},
		},
	},
	controls: [
		{
			id: "project",
			label: "Project",
			kind: "filter",
			member: "task.projectId",
			ops: ["equals"],
			values: "lookup",
			multi: true,
		},
	],
	scope: { bySource: {} },
};

const VIEWERS: Record<string, ViewerFor<typeof model>> = {
	a: { id: "u1", tenant: { org: "a" }, roles: [] },
	b: { id: "u2", tenant: { org: "b" }, roles: [] },
};

const db = new PGlite();
/** Every statement the engine sent, to see which tables a tile read. */
const sent: string[] = [];
beforeAll(async () => {
	await db.exec(`CREATE TABLE jtask (id text PRIMARY KEY, org_id text, project_id text);
		CREATE TABLE jproject (org_id text, id text, name text, PRIMARY KEY (org_id, id));
		INSERT INTO jtask VALUES ('t1', 'a', 'p1'), ('t2', 'a', 'p1'), ('t3', 'a', 'p2'), ('t4', 'a', 'p9'),
			('t5', 'b', 'p1');
		-- The same project id in two orgs, under different names: each org sees its own.
		INSERT INTO jproject VALUES ('a', 'p1', 'Alpha'), ('a', 'p2', 'Beta'), ('b', 'p1', 'Secret of b');`);
});
afterAll(() => db.close());

const dash = deriveDashboards({
	model,
	viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	access: { can: () => true },
	connections: {
		main: postgresConnection({
			run: async (text, params) => {
				sent.push(text);
				return (await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows;
			},
		}),
	},
	dashboards: [{ key: "tasks", document: doc }],
	trustedOrigins: ["https://app.example"],
});
const handler = (r: Request) => dash.handler(r);
const dashboardId = "default:tasks";

describe("a dimension named one join away", () => {
	it("labels each id from the other table, its own org's names only", async () => {
		const r = await call(
			"/dashboards/tile",
			"a",
			{ dashboardId, widgetId: "byProject" },
			{ handler },
		);
		const ids = (r.body.rows as unknown[][]).map((row) => row[0]);
		expect(new Set(ids)).toEqual(new Set(["p1", "p2", "p9"]));
		const column = (r.body.columns as { member?: string; labels?: unknown; label?: string }[]).find(
			(c) => c.member === "task.projectId",
		);
		// p9 has no row in the other table: it has no name, and shows as itself.
		expect(column?.labels).toEqual({ p1: "Alpha", p2: "Beta" });
		expect(JSON.stringify(r.body)).not.toContain("Secret of b");
	});

	it("reads the other table only for the names, never for the numbers", async () => {
		sent.length = 0;
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
		};
		const total = await call("/query/run", "a", { query }, { handler });
		expect(total.status).toBe(200);
		expect(sent.join("\n")).not.toContain("jproject");
	});

	// The names are binary text, so a search is in their own case.
	it("lists ids with their names, searched by the name", async () => {
		const listed = await call(
			"/dashboards/control-values",
			"a",
			{ dashboardId, controlId: "project", search: "Bet" },
			{ handler },
		);
		expect(listed.body).toEqual({ values: ["p2"], more: false, labels: { p2: "Beta" } });
		const theirs = await call(
			"/dashboards/control-values",
			"b",
			{ dashboardId, controlId: "project" },
			{ handler },
		);
		expect(theirs.body).toEqual({ values: ["p1"], more: false, labels: { p1: "Secret of b" } });
	});

	it("names the value in a drill's path, never its id", async () => {
		const tile = (
			await call("/dashboards/tile", "a", { dashboardId, widgetId: "byProject" }, { handler })
		).body as unknown as { rows: unknown[][]; drill: { execution: string; answer: string } };
		const at = tile.rows.findIndex((r) => r[0] === "p2");
		const opened = await call(
			"/dashboards/drill",
			"a",
			{
				state: {
					origin: { kind: "dashboard", dashboardId, widgetId: "byProject", picks: {} },
					execution: tile.drill.execution,
					path: [`${tile.drill.answer}#${String(at)}`],
					view: { by: "items" },
				},
			},
			{ handler },
		);
		const path = (opened.body as unknown as { path: { value: unknown }[] }).path;
		expect(path.map((c) => c.value)).toEqual(["Beta"]);
	});

	it("names the field in Records too, its own org's names only", async () => {
		const tile = (
			await call("/dashboards/tile", "a", { dashboardId, widgetId: "byProject" }, { handler })
		).body as unknown as { rows: unknown[][]; drill: { execution: string; answer: string } };
		const at = tile.rows.findIndex((r) => r[0] === "p1");
		const opened = await call(
			"/dashboards/drill",
			"a",
			{
				state: {
					origin: { kind: "dashboard", dashboardId, widgetId: "byProject", picks: {} },
					execution: tile.drill.execution,
					path: [`${tile.drill.answer}#${String(at)}`],
					view: { by: "items" },
				},
			},
			{ handler },
		);
		const view = (
			opened.body as unknown as { view: { columns: { member: string; labels?: unknown }[] } }
		).view;
		const column = view.columns.find((c) => c.member === "task.projectId");
		expect(column?.labels).toEqual({ p1: "Alpha" });
		expect(JSON.stringify(opened.body)).not.toContain("Secret of b");
	});

	it("refuses a name through a join that does not exist or reaches many rows", () => {
		const shownAs = (to: string) => ({
			...model,
			sources: {
				...model.sources,
				task: {
					...model.sources.task,
					joins: {
						project: { ...model.sources.task.joins.project, relationship: "one_to_many" as const },
					},
					dimensions: {
						projectId: { ...model.sources.task.dimensions.projectId, shownAs: to },
					},
				},
			},
		});
		const codes = (m: unknown) =>
			validateModel(m as typeof model).map((i: { code: string }) => i.code);
		expect(codes(shownAs("project.name"))).toContain("SHOWN_AS_UNKNOWN");
		expect(codes(shownAs("nowhere.name"))).toContain("SHOWN_AS_UNKNOWN");
		expect(codes(model)).not.toContain("SHOWN_AS_UNKNOWN");
	});
});

// The names table has a field on the id the join matches, so the names are read from it alone:
// reading them through the rows that hold the ids would read every task (all of an account's
// sessions, for a few plans' names).
const keyed = {
	...model,
	sources: {
		...model.sources,
		project: {
			...model.sources.project,
			dimensions: {
				...model.sources.project.dimensions,
				id: { kind: "string" as const, column: "id", collation: "binary" as const, hidden: true },
			},
		},
	},
};
const keyedSent: string[] = [];
const keyedOptions = {
	model: keyed,
	viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
	access: { can: () => true },
	connections: {
		main: postgresConnection({
			run: async (text, params) => {
				keyedSent.push(text);
				return (await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows;
			},
		}),
	},
	dashboards: [{ key: "tasks", document: doc }],
	trustedOrigins: ["https://app.example"],
} satisfies DashOptions;
const keyedDash = deriveDashboards(keyedOptions);

describe("a name one join away, from a names table with a field on the id", () => {
	it("reads the names from that table alone, its own org's only", async () => {
		keyedSent.length = 0;
		const r = await call(
			"/dashboards/tile",
			"a",
			{ dashboardId, widgetId: "byProject" },
			{ handler: (q: Request) => keyedDash.handler(q) },
		);
		const column = (r.body.columns as { member?: string; labels?: unknown }[]).find(
			(c) => c.member === "task.projectId",
		);
		expect(column?.labels).toEqual({ p1: "Alpha", p2: "Beta" });
		expect(JSON.stringify(r.body)).not.toContain("Secret of b");
		const names = keyedSent.filter((text) => text.includes("jproject"));
		expect(names.length).toBeGreaterThan(0);
		expect(names.every((text) => !text.includes("jtask"))).toBe(true);
	});
});

it("resolves names when the lookup table declares no measure", async () => {
	const lookup = { ...keyed.sources.project, measures: {} };
	const server = deriveDashboards({
		...keyedOptions,
		model: { ...keyed, sources: { ...keyed.sources, project: lookup } },
	});
	const result = await call(
		"/dashboards/tile",
		"a",
		{ dashboardId, widgetId: "byProject" },
		{ handler: server.handler },
	);
	expect(result.status).toBe(200);
	expect(result.body.columns).toContainEqual(
		expect.objectContaining({ labels: { p1: "Alpha", p2: "Beta" } }),
	);
});

const restricted = deriveDashboards({
	...keyedOptions,
	access: {
		can: (_viewer, _verb, resource) => resource.kind !== "member" || resource.id !== "project.name",
	},
});
it("omits a Records field whose display name the viewer cannot read", async () => {
	const query = {
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.count" }],
	};
	const answer = await call("/query/run", "a", { query }, { handler: restricted.handler });
	const { execution } = answer.body.drill as { execution: string };
	const result = await call(
		"/query/drill",
		"a",
		{ state: { origin: { kind: "query", query }, execution, path: [], view: { by: "items" } } },
		{ handler: restricted.handler },
	);
	expect(result.status).toBe(200);
	expect(result.body).toMatchObject({ view: { by: "items" } });
	expect(JSON.stringify(result.body)).not.toContain("Alpha");
});
