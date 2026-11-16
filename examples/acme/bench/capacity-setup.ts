// The capacity bench's database and server: Acme's schema on a real Postgres, filled to a
// chosen size in SQL, served by the library through node-postgres. See bench/README.md.

import { deriveDashboards, nodePostgres } from "derive-dashboards";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import type { Pool } from "pg";
import { PEOPLE } from "../src/app.ts";
import { OVERVIEW } from "../src/dashboards.ts";
import { acmeModel } from "../src/model.ts";
import { SCHEMA } from "../src/seed.ts";
import { TRIAGE } from "../src/triage.ts";

/** The indexes a host would add for this workload, beside the primary keys. */
const INDEXES = [
	"CREATE INDEX task_project_created ON task (project_id, created_at)",
	"CREATE INDEX task_assignee ON task (assignee_id)",
	"CREATE INDEX invoice_org_issued ON invoice (org_id, issued_on)",
];

/** Fills one org: 12 people, 6 projects, `tasks` tasks over 90 days, a tenth as many invoices. */
const orgRows = (org: string, tasks: number, now: string) => `
INSERT INTO person SELECT '${org}-u' || i, '${org}', 'Person ' || i, (ARRAY['design','platform','growth'])[i % 3 + 1]
	FROM generate_series(0, 11) AS i;
INSERT INTO project SELECT '${org}-p' || i, '${org}', 'Project ' || i, (ARRAY['design','platform','growth'])[i / 2 + 1]
	FROM generate_series(0, 5) AS i;
INSERT INTO task
SELECT '${org}-t' || i, '${org}-p' || (i % 6),
	CASE WHEN random() < 0.9 THEN '${org}-u' || (i % 12) END,
	CASE WHEN done THEN 'done' ELSE (ARRAY['todo','doing','review'])[i % 3 + 1] END,
	(ARRAY['low','medium','high','urgent'])[i % 4 + 1],
	CASE WHEN random() < 0.85 THEN round((0.25 + random() * 15.75)::numeric, 2) END,
	created, CASE WHEN done AND created + interval '5 days' < timestamptz '${now}' THEN created + interval '2 days' END
FROM (
	SELECT i, random() < 0.6 AS done, timestamptz '${now}' - random() * interval '90 days' AS created
	FROM generate_series(0, ${String(tasks - 1)}) AS i
) AS t;
INSERT INTO invoice SELECT '${org}-i' || i, '${org}', (ARRAY['starter','team','business'])[i % 3 + 1],
	(ARRAY[2900, 9900, 49900])[i % 3 + 1] * (1 + i % 12), (timestamptz '${now}' - (i % 180) * interval '1 day')::date
	FROM generate_series(0, ${String(Math.max(150, tasks / 10) - 1)}) AS i;`;

/** Makes Acme's tables in an empty database and fills two orgs to `tasks` tasks each. */
export async function fill(pool: Pool, tasks: number, now: Date): Promise<void> {
	await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
	await pool.query(foldFunctionSql());
	await pool.query(SCHEMA);
	await pool.query("SELECT setseed(0.42)");
	// oxlint-disable-next-line no-await-in-loop -- one org after the other, in one database
	for (const org of ["acme", "globex"]) await pool.query(orgRows(org, tasks, now.toISOString()));
	for (const index of INDEXES) await pool.query(index); // oxlint-disable-line no-await-in-loop
	await pool.query("ANALYZE");
}

/** Who a bench request is: the person named in its x-person header. */
const viewerOf = (request: Request) =>
	PEOPLE[request.headers.get("x-person") ?? ""]?.viewer ?? null;

/** Acme's dashboards over the pool, as the sample serves them, with the time pinned. */
export function serve(pool: Pool, now: Date) {
	const { connection } = nodePostgres(pool);
	return deriveDashboards({
		model: acmeModel,
		viewer: viewerOf,
		access: {
			can: (viewer, verb, resource) =>
				verb === "view" || resource.kind === "source" || resource.kind === "member"
					? verb === "view"
					: viewer.roles?.includes("admin") === true,
		},
		connections: { main: connection },
		dashboards: [OVERVIEW, TRIAGE],
		secret: "capacity-bench-sample-secret-not-for-production",
		time: { timezone: "America/New_York" },
		now: () => now,
	});
}

/** The overview's widgets, as tile requests name them. */
export const WIDGETS = Object.keys(OVERVIEW.document.widgets);
export const DASHBOARD = "default:overview";
