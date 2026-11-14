import { PGlite } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import { afterAll, describe, expect, it } from "vitest";
import { acmeDashboards, acmeStore } from "../src/app.ts";
import { OVERVIEW } from "../src/dashboards.ts";
import { seed } from "../src/seed.ts";

/**
 * The M1 tenancy suite on the sample: no row crosses a tenant or a policy. For each person, a
 * second database changes rows that person must not see: another workspace's tasks, invoices
 * and people, and for Grace the tasks of other teams' projects too. Every tile, the rows behind
 * it and the Status control's values must come out the same on both databases.
 */
const NOW = new Date(Date.UTC(2026, 10, 11, 12));

/** Changes every row of the matching tasks, adds more of them, and changes invoices and people of `org`. */
function noise(org: string, projects: string): string {
	return `
UPDATE task SET hours = hours * 10, status = 'review', priority = 'urgent' WHERE project_id LIKE '${projects}';
INSERT INTO task (id, project_id, assignee_id, status, priority, hours, created_at, closed_at)
	SELECT id || '-x', project_id, assignee_id, 'blocked', priority, 99, created_at, NULL FROM task WHERE project_id LIKE '${projects}';
UPDATE invoice SET amount_cents = amount_cents * 3 WHERE org_id = '${org}';
UPDATE person SET name = 'Changed ' || name WHERE org_id = '${org}';`;
}

const SCENARIOS = {
	ada: ["globex", noise("globex", "globex-%")],
	hal: ["acme", noise("acme", "acme-%")],
	// Grace sees the design team's projects (p0, p1) at Acme; every other Acme project's tasks change, and Globex.
	grace: [
		"other teams",
		`${noise("globex", "globex-%")}
UPDATE task SET hours = hours * 10, status = 'review' WHERE project_id IN ('acme-p2', 'acme-p3', 'acme-p4', 'acme-p5');
INSERT INTO task (id, project_id, assignee_id, status, priority, hours, created_at, closed_at)
	SELECT id || '-x', project_id, assignee_id, 'blocked', priority, 99, created_at, NULL FROM task WHERE project_id IN ('acme-p2', 'acme-p3', 'acme-p4', 'acme-p5');`,
	],
} as const;

const open: PGlite[] = [];
afterAll(() => Promise.all(open.map((db) => db.close())));

async function database(extra?: string) {
	const db = new PGlite();
	open.push(db);
	await db.exec(foldFunctionSql());
	await seed(db, NOW.getTime());
	if (extra !== undefined) await db.exec(extra);
	await createTables(acmeStore(db));
	return acmeDashboards(db, () => NOW);
}

type Dashboards = Awaited<ReturnType<typeof database>>;

async function post(
	dash: Dashboards,
	person: string,
	path: string,
	body: unknown,
): Promise<unknown> {
	const response = await dash.handler(
		new Request(`http://acme.test/api/dashboards${path}`, {
			method: "POST",
			headers: { cookie: `acme_person=${person}`, "content-type": "application/json" },
			body: JSON.stringify(body),
		}),
	);
	const answer: unknown = await response.json();
	if (typeof answer !== "object" || answer === null || !("receipt" in answer)) return answer;
	const { receipt: _receipt, ...levels } = answer;
	return levels;
}

/** Everything a person sees on the dashboard: each tile's answer, the rows behind it, the Status values. */
async function everything(dash: Dashboards, person: string) {
	const dashboardId = "default:overview";
	const widgets = Object.keys(OVERVIEW.document.widgets);
	const tiles = await Promise.all(
		widgets.map((widgetId) => post(dash, person, "/dashboards/tile", { dashboardId, widgetId })),
	);
	const rows = await post(dash, person, "/dashboards/records", {
		dashboardId,
		widgetId: "byStatus",
		limit: 200,
	});
	const values = await post(dash, person, "/dashboards/control-values", {
		dashboardId,
		controlId: "status",
	});
	// The cursor and a tile's drill selections are sealed with a fresh nonce each time, so they
	// are compared by being there, not by text.
	const { next, ...page } = rows as { next?: unknown };
	const answers = tiles.map((tile) => {
		const { drill, ...answer } = tile as { drill?: { closed?: readonly unknown[] } };
		// Sealed parts differ on every read; whether the tile drills, and which rows do not, stay.
		return { ...answer, drills: drill === undefined ? undefined : (drill.closed ?? []).length };
	});
	return { tiles: answers, rows: { ...page, more: next !== undefined }, values };
}

describe("no row crosses a tenant or a policy", () => {
	for (const [person, [hidden, sql]] of Object.entries(SCENARIOS)) {
		it(`${person}'s dashboard is the same whatever happens to ${hidden}'s rows`, async () => {
			const [before, after] = await Promise.all([database(), database(sql)]);
			const seen = await everything(before, person);
			expect(seen.tiles).toHaveLength(Object.keys(OVERVIEW.document.widgets).length);
			expect(await everything(after, person)).toEqual(seen);
		}, 60_000);
	}

	it("the changes are visible to the people allowed to see them", async () => {
		const [before, after] = await Promise.all([database(), database(SCENARIOS.ada[1])]);
		expect(await everything(after, "hal")).not.toEqual(await everything(before, "hal"));
	}, 60_000);
});
