import type { TileAnswer } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acmeDashboards, acmeStore } from "../src/app.ts";
import { seed } from "../src/seed.ts";

/**
 * The M1 exit check on the sample: every tile's numbers equal SQL written by hand against the
 * host's own tables, with the access rules spelled out in the SQL. Nothing here calls the engine
 * to get an expected value.
 *
 * Now is 2026-11-11 12:00Z; the dashboard's zone is New York. "Last 30 days" with the current
 * day is [2026-10-13 00:00 New York, now): today's start is 2026-11-11 00:00 EST, back 29 days.
 */
const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const FROM = "(timestamp '2026-10-13 00:00' AT TIME ZONE 'America/New_York')";
const TO = "timestamptz '2026-11-11T12:00:00Z'";
const IN_RANGE = `t.created_at >= ${FROM} AND t.created_at < ${TO}`;
/** Ada sees every Acme project; Grace sees the design team's. */
const ADA = "p.org_id = 'acme'";
const GRACE = "p.org_id = 'acme' AND p.team = 'design'";

const db = new PGlite();
const dashboards = acmeDashboards(db, () => NOW);

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await seed(db, NOW.getTime());
	await createTables(acmeStore(db));
});
afterAll(() => db.close());

async function tile(person: string, widgetId: string): Promise<TileAnswer> {
	const response = await dashboards.handler(
		new Request("http://acme.test/api/dashboards/dashboards/tile", {
			method: "POST",
			headers: { cookie: `acme_person=${person}`, "content-type": "application/json" },
			body: JSON.stringify({ dashboardId: "default:overview", widgetId }),
		}),
	);
	if (!response.ok) throw new Error(`tile ${widgetId} failed: ${await response.text()}`);
	return (await response.json()) as TileAnswer;
}

async function sql(text: string, params: unknown[] = []): Promise<unknown[][]> {
	return (await db.query<unknown[]>(text, params, { rowMode: "array" })).rows;
}

/** The one row a hand query returns. */
async function one(text: string, params: unknown[] = []): Promise<unknown[]> {
	const [row] = await sql(text, params);
	if (row === undefined) throw new Error("The hand query returned no row.");
	return row;
}

const rowsOf = (person: string, widgetId: string) => tile(person, widgetId);
const int = (v: unknown) => ({ t: "int", v: String(v) });
const dec = (v: unknown) => ({ t: "decimal", v: String(v) });
const TASKS = "task t JOIN project p ON p.id = t.project_id";
const OTHER = { mark: "other" };

/** part × 100 / whole, rounded half to even to six places, worked in integers. */
function sharePercent(part: bigint, whole: bigint): string {
	const scaled = part * 100n * 1_000_000n;
	const [q, r] = [scaled / whole, scaled % whole];
	const up = 2n * r > whole || (2n * r === whole && q % 2n === 1n);
	const v = (up ? q + 1n : q).toString().padStart(7, "0");
	return `${v.slice(0, -6)}.${v.slice(-6)}`;
}
const ALL = { mark: "all" };

describe("Acme's dashboard equals hand-written SQL", () => {
	it("open tasks, hours and hours per task for Ada, last 30 days", async () => {
		const [open] = await one(
			`SELECT count(*) FROM ${TASKS} WHERE ${ADA} AND ${IN_RANGE} AND t.status <> 'done'`,
		);
		const [hours, avg] = await one(
			`SELECT sum(t.hours)::text, round(sum(t.hours) / count(t.hours), 6)::text FROM ${TASKS} WHERE ${ADA} AND ${IN_RANGE}`,
		);
		expect((await rowsOf("ada", "open")).rows).toEqual([[int(open)]]);
		expect((await rowsOf("ada", "hours")).rows).toEqual([[dec(hours)]]);
		expect((await rowsOf("ada", "avgHours")).rows).toEqual([[dec(avg)]]);
	});

	// With no order and no limit, groups come in key order (code point), as in the oracle.
	it("tasks by status for Grace: only the design team's projects", async () => {
		const expected = await sql(
			`SELECT t.status, count(*) FROM ${TASKS} WHERE ${GRACE} AND ${IN_RANGE} GROUP BY t.status ORDER BY t.status COLLATE "C"`,
		);
		const got = (await rowsOf("grace", "byStatus")).rows;
		expect(got).toEqual(expected.map(([status, n]) => [status, int(n)]));
	});

	it("hours by assignee for Ada: the top 5, Other and the total", async () => {
		const groups = await sql(
			`SELECT a.name, sum(t.hours)::text, count(*) FROM ${TASKS} LEFT JOIN person a ON a.id = t.assignee_id
			 WHERE ${ADA} AND ${IN_RANGE} GROUP BY a.name
			 ORDER BY sum(t.hours) DESC NULLS LAST, a.name COLLATE "C" NULLS LAST`,
		);
		const top = groups.slice(0, 5).map(([name]) => name);
		const [otherHours, otherCount] = await one(
			`SELECT sum(t.hours)::text, count(*) FROM ${TASKS} LEFT JOIN person a ON a.id = t.assignee_id
			 WHERE ${ADA} AND ${IN_RANGE}
			 AND NOT EXISTS (SELECT 1 FROM unnest($1::text[]) AS k(name) WHERE k.name IS NOT DISTINCT FROM a.name)`,
			[top],
		);
		const [totalHours, totalCount] = await one(
			`SELECT sum(t.hours)::text, count(*) FROM ${TASKS} WHERE ${ADA} AND ${IN_RANGE}`,
		);
		const got = await rowsOf("ada", "byAssignee");
		expect(got.rows).toEqual([
			...groups.slice(0, 5).map(([name, h, n]) => [name, dec(h), int(n)]),
			[OTHER, dec(otherHours), int(otherCount)],
			[ALL, dec(totalHours), int(totalCount)],
		]);
	});

	it("tasks by assignee and priority for Ada: each dimension's own top, and Other", async () => {
		const assignees = (
			await sql(
				`SELECT a.name FROM ${TASKS} LEFT JOIN person a ON a.id = t.assignee_id
				 WHERE ${ADA} AND ${IN_RANGE} GROUP BY a.name
				 ORDER BY count(*) DESC, a.name COLLATE "C" NULLS LAST LIMIT 5`,
			)
		).map(([name]) => name);
		const priorities = (
			await sql(
				`SELECT t.priority FROM ${TASKS} WHERE ${ADA} AND ${IN_RANGE} GROUP BY t.priority
				 ORDER BY count(*) DESC, t.priority COLLATE "C" NULLS LAST LIMIT 2`,
			)
		).map(([p]) => p);
		const kept = (column: string, n: number) =>
			`EXISTS (SELECT 1 FROM unnest($${n}::text[]) AS k(v) WHERE k.v IS NOT DISTINCT FROM ${column})`;
		const from = `${TASKS} LEFT JOIN person a ON a.id = t.assignee_id WHERE ${ADA} AND ${IN_RANGE} AND ${kept("a.name", 1)}`;
		const rows = await sql(
			`SELECT a.name, t.priority, count(*) FROM ${from} AND ${kept("t.priority", 2)}
			 GROUP BY 1, 2 ORDER BY a.name COLLATE "C" NULLS LAST, t.priority COLLATE "C" NULLS LAST`,
			[assignees, priorities],
		);
		const other = await sql(
			`SELECT a.name, count(*) FROM ${from} AND NOT ${kept("t.priority", 2)}
			 GROUP BY 1 ORDER BY a.name COLLATE "C" NULLS LAST`,
			[assignees, priorities],
		);
		const got = await rowsOf("ada", "workload");
		expect(other.length).toBeGreaterThan(0);
		expect(got.rows).toEqual([
			...rows.map(([name, p, n]) => [name, p, int(n)]),
			...other.map(([name, n]) => [name, OTHER, int(n)]),
		]);
	});

	it("share of tasks by status for Grace: each status of all her tasks", async () => {
		const groups = await sql(
			`SELECT t.status, count(*) FROM ${TASKS} WHERE ${GRACE} AND ${IN_RANGE}
			 GROUP BY t.status ORDER BY t.status COLLATE "C"`,
		);
		const total = groups.reduce((sum, [, n]) => sum + BigInt(String(n)), 0n);
		const got = (await rowsOf("grace", "statusShare")).rows;
		expect(got).toEqual(
			groups.map(([status, n]) => [status, int(n), dec(sharePercent(BigInt(String(n)), total))]),
		);
	});

	it("revenue by month for Ada, last 6 months with zero fill; Grace has no access", async () => {
		const months = await sql(
			`SELECT to_char(m, 'YYYY-MM-DD'), coalesce((SELECT sum(amount_cents) FROM invoice
			   WHERE org_id = 'acme' AND date_trunc('month', issued_on) = m), 0)
			 FROM generate_series(date '2026-06-01', date '2026-11-01', interval '1 month') AS m`,
		);
		const cents = (c: unknown) => (Number(c) / 100).toFixed(2);
		expect((await rowsOf("ada", "revenue")).rows).toEqual(
			months.map(([m, c]) => [m, dec(cents(c))]),
		);
		expect(await tile("grace", "revenue")).toMatchObject({ rows: [], unreadable: true });
	});
});
