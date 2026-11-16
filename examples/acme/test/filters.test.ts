import { PGlite } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import { afterAll, describe, expect, it } from "vitest";
import { acmeDashboards, acmeStore } from "../src/app.ts";
import { seed } from "../src/seed.ts";

/** What the filter bar reads from the server: values a viewer may pick, in the model's order, and field hints. */
const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const db = new PGlite();
afterAll(() => db.close());

async function setup() {
	await db.exec(foldFunctionSql());
	await seed(db, NOW.getTime());
	await createTables(acmeStore(db));
	return acmeDashboards(db, () => NOW);
}
const ready = await setup();

async function call(person: string, path: string, body?: unknown): Promise<unknown> {
	const dash = ready;
	const response = await dash.handler(
		new Request(`http://acme.test/api/dashboards${path}`, {
			method: body === undefined ? "GET" : "POST",
			headers: { cookie: `acme_person=${person}`, "content-type": "application/json" },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		}),
	);
	return response.json();
}

const values = async (person: string, controlId: string) =>
	(
		(await call(person, "/dashboards/control-values", {
			dashboardId: "default:overview",
			controlId,
			limit: 200,
		})) as { values: unknown[] }
	).values;

describe("filter values", () => {
	it("Grace is offered only the people assigned to tasks she can see", async () => {
		// Someone who works only on another team's project: Grace must never be offered them.
		await db.exec(`
			INSERT INTO person (id, org_id, name, team) VALUES ('acme-hidden', 'acme', 'Zed Hidden', 'Platform');
			INSERT INTO task (id, project_id, assignee_id, status, priority, hours, created_at, closed_at)
				VALUES ('acme-hidden-t', 'acme-p2', 'acme-hidden', 'doing', 'high', 3, now(), NULL);`);
		const { rows } = await db.query<{ name: string }>(
			`SELECT DISTINCT p.name FROM task t JOIN person p ON p.id = t.assignee_id
			 WHERE t.project_id IN ('acme-p0', 'acme-p1') ORDER BY 1`,
		);
		const offered = (await values("grace", "assignee")).filter((v) => v !== null);
		expect(offered.map(String).toSorted((a, b) => a.localeCompare(b))).toEqual(
			rows.map((r) => r.name),
		);
		// Someone assigned only to other teams' tasks exists, so the check can fail.
		const { rows: others } = await db.query<{ name: string }>(
			`SELECT DISTINCT p.name FROM task t JOIN person p ON p.id = t.assignee_id
			 WHERE t.project_id LIKE 'acme-%' AND t.project_id NOT IN ('acme-p0', 'acme-p1')
			 AND p.id NOT IN (SELECT assignee_id FROM task WHERE project_id IN ('acme-p0', 'acme-p1') AND assignee_id IS NOT NULL)`,
		);
		expect(others.length).toBeGreaterThan(0);
		for (const { name } of others) expect(offered).not.toContain(name);
	}, 60_000);

	it("a looked-up list comes back in the order the model declares", async () => {
		const status = await values("ada", "status");
		const declared = ["todo", "doing", "review", "done"];
		expect(status).toEqual(declared.filter((v) => status.includes(v)));
	}, 60_000);

	it("the meta tells a filter bar each field's tones, buckets and unit", async () => {
		const meta = (await call("ada", "/meta")) as {
			sources: {
				name: string;
				dimensions: { id: string; tones?: unknown; buckets?: unknown; unit?: unknown }[];
			}[];
		};
		const task = meta.sources.find((s) => s.name === "task");
		const dim = (id: string) => task?.dimensions.find((d) => d.id === id);
		expect(dim("task.status")?.tones).toEqual({ done: "positive", review: "warning" });
		expect(dim("task.hoursLogged")).toMatchObject({ buckets: [2, 8], unit: "h" });
	}, 60_000);
});

describe("the shadcn filter bar", () => {
	it("Acme's copy is the registry item as `shadcn add` installs it", async () => {
		const { readFile } = await import("node:fs/promises");
		const source = await readFile(
			new URL("../../../registry/filter-bar/filter-bar.tsx", import.meta.url),
			"utf8",
		);
		const installed = await readFile(
			new URL("../web/components/filter-bar.tsx", import.meta.url),
			"utf8",
		);
		// The CLI drops the item's leading comment; everything after it must be the same.
		const body = (text: string) => text.replace(/^(\/\/.*\n)+/u, "");
		expect(body(installed)).toBe(body(source));
	});
});
