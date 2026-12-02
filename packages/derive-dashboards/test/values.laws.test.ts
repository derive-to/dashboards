import { type Doc, defineModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { call } from "./fixture";

/**
 * Laws of a page of a field's values, where the field is shown by another field's name: the
 * labels are of the values the page lists, each of them and no other, and each is a name that
 * value has. Checked on every combination of a small world: both endpoints that list values,
 * every page size from one to past the end, and searches that match all, some and none. The
 * world has two values with one name, and a value with two names.
 */
const NAMES: Record<string, readonly string[]> = {
	p1: ["Alpha"],
	p2: ["Alpha"],
	p3: ["Beta"],
	p4: ["Zed", "Aaron"],
	p5: ["Gamma"],
};
const ROWS = Object.entries(NAMES).flatMap(([id, names]) => names.map((name) => ({ id, name })));

const model = defineModel({
	version: 1,
	sources: {
		task: {
			table: "vtask",
			in: "main",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				project: { kind: "string", column: "project_name", collation: "ci" },
				projectId: {
					kind: "string",
					column: "project_id",
					collation: "binary",
					shownAs: "project",
					values: "lookup",
				},
			},
		},
	},
});

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Tasks" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {},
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

const db = new PGlite();
beforeAll(async () => {
	// The names are matched without case, which reads through the library's fold function.
	await db.exec(foldFunctionSql());
	await db.exec("CREATE TABLE vtask (id serial PRIMARY KEY, project_id text, project_name text)");
	for (const row of ROWS) {
		// oxlint-disable-next-line no-await-in-loop -- a few rows, loaded once
		await db.query("INSERT INTO vtask (project_id, project_name) VALUES ($1, $2)", [
			row.id,
			row.name,
		]);
	}
});
afterAll(() => db.close());

const { handler } = deriveDashboards({
	model,
	viewer: () => ({ id: "u1" }),
	access: { can: () => true },
	connections: {
		main: postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "tasks", document: doc }],
});

type Page = { values: string[]; more: boolean; labels: Record<string, string> };

/** Each endpoint that lists a field's values, as a function of the page asked for. */
const ENDPOINTS = {
	"/dashboards/control-values": (page: object) => ({
		dashboardId: "default:tasks",
		controlId: "project",
		...page,
	}),
	"/meta/values": (page: object) => ({ member: "task.projectId", ...page }),
};
type Endpoint = keyof typeof ENDPOINTS;
const PATHS = Object.keys(ENDPOINTS) as Endpoint[];

/** Every page size from one to past the end, with no search and with ones that match all, some and none. */
const LIMITS = [...ROWS.map((_, i) => i + 1), ROWS.length + 1];
const SEARCHES = [undefined, "a", "alp", "zed", "nothing"];
const PAGES = [undefined, ...LIMITS].flatMap((limit) =>
	SEARCHES.map((search) => ({
		...(limit === undefined ? {} : { limit }),
		...(search === undefined ? {} : { search }),
	})),
);

/** One page as an endpoint answers it; a page with no label says so with none. */
async function listed(endpoint: Endpoint, page: object): Promise<Page> {
	const response = await call(endpoint, "u1", ENDPOINTS[endpoint](page), { handler });
	if (response.status !== 200) throw new Error(JSON.stringify(response.body));
	const body = response.body as unknown as Omit<Page, "labels"> & Partial<Pick<Page, "labels">>;
	return { ...body, labels: body.labels ?? {} };
}

/** Whether a label is a name its value has. */
const named = ([value, label]: [string, string]) => NAMES[value]?.includes(label) === true;

const CASES = PATHS.flatMap((endpoint) => PAGES.map((page) => ({ endpoint, page })));

describe("a page of a labelled field's values", () => {
	it.each(CASES)("labels the values it lists, and no other ($endpoint, $page)", async (at) => {
		const { values, labels } = await listed(at.endpoint, at.page);
		expect(Object.keys(labels).toSorted()).toEqual(values.toSorted());
		// Each label is a name its value has, and each value is listed once.
		expect(Object.entries(labels).filter((label) => !named(label))).toEqual([]);
		expect(new Set(values).size).toBe(values.length);
	});

	it.each(PATHS)("%s lists a shorter page as the start of a longer one", async (endpoint) => {
		const all = await listed(endpoint, {});
		expect(all.values.toSorted()).toEqual(Object.keys(NAMES));
		for (const limit of LIMITS) {
			// oxlint-disable-next-line no-await-in-loop -- one page at a time
			const page = await listed(endpoint, { limit });
			expect(page.values).toEqual(all.values.slice(0, page.values.length));
			expect(page.values.length).toBeLessThanOrEqual(limit);
		}
	});

	it("reads chosen values back with their labels alone", async () => {
		const chosen = await listed("/dashboards/control-values", { keys: ["p3", "p4"], limit: 1 });
		expect(Object.keys(chosen.labels)).toEqual(chosen.values);
	});
});
