import { PGlite } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import type { TileAnswer } from "derive-dashboards/core";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acmeDashboards, acmeStore } from "../src/app.ts";
import { seed } from "../src/seed.ts";

/**
 * The M1 exit check on the sample: every tile's numbers equal SQL written by hand against the
 * host's own tables, with the access rules spelled out in the SQL. Nothing here calls the engine
 * to get an expected value.
 *
 * Now is 2026-11-11 12:00Z; the dashboard's zone is New York. "Last 30 days" is whole days, so it
 * ends where today starts: [2026-10-12 00:00 New York, 2026-11-11 00:00 New York). "Last 90 days"
 * starts on 2026-08-13.
 */
const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const NEW_YORK = (day: string) => `(timestamp '${day} 00:00' AT TIME ZONE 'America/New_York')`;
const opened = (from: string) =>
	`t.created_at >= ${NEW_YORK(from)} AND t.created_at < ${NEW_YORK("2026-11-11")}`;
const LAST_30 = opened("2026-10-12");
const LAST_90 = opened("2026-08-13");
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

async function tile(person: string, at: string): Promise<TileAnswer> {
	const [dashboard, widgetId] = at.split(".");
	const response = await dashboards.handler(
		new Request("http://acme.test/api/dashboards/dashboards/tile", {
			method: "POST",
			headers: { cookie: `acme_person=${person}`, "content-type": "application/json" },
			body: JSON.stringify({ dashboardId: `default:${dashboard ?? ""}`, widgetId }),
		}),
	);
	if (!response.ok) throw new Error(`tile ${at} failed: ${await response.text()}`);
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

const rowsOf = async (person: string, at: string) => (await tile(person, at)).rows;
/** A hand query's number as its digits: Postgres sends a count or a numeric as text or a number. */
function digits(v: unknown): string {
	if (typeof v === "string" || typeof v === "number" || typeof v === "bigint") return String(v);
	throw new Error(`Expected a number from the hand query, not ${typeof v}.`);
}

const int = (v: unknown) => ({ t: "int", v: digits(v) });
const dec = (v: unknown) => (v === null ? null : { t: "decimal", v: digits(v) });
const TASKS = "task t JOIN project p ON p.id = t.project_id";
const ALL = { mark: "all" };

/** part × 100 / whole, rounded half to even to six places, worked in integers. */
function sharePercent(part: bigint, whole: bigint): string {
	const scaled = part * 100n * 1_000_000n;
	const [q, r] = [scaled / whole, scaled % whole];
	const up = 2n * r > whole || (2n * r === whole && q % 2n === 1n);
	const v = (up ? q + 1n : q).toString().padStart(7, "0");
	return `${v.slice(0, -6)}.${v.slice(-6)}`;
}

describe("Acme's dashboards equal hand-written SQL", () => {
	it("open tasks, hours and hours per task for Ada, last 30 days", async () => {
		const [open] = await one(
			`SELECT count(*) FROM ${TASKS} WHERE ${ADA} AND ${LAST_30} AND t.status <> 'done'`,
		);
		const [unassigned] = await one(
			`SELECT count(*) FROM ${TASKS} WHERE ${ADA} AND ${LAST_30} AND t.status <> 'done' AND t.assignee_id IS NULL`,
		);
		const [hours, avg] = await one(
			`SELECT sum(t.hours)::text, round(sum(t.hours) / count(t.hours), 6)::text FROM ${TASKS} WHERE ${ADA} AND ${LAST_30}`,
		);
		expect(await rowsOf("ada", "workload.open")).toEqual([[int(open)]]);
		expect(await rowsOf("ada", "workload.unassigned")).toEqual([[int(unassigned)]]);
		expect(await rowsOf("ada", "workload.hours")).toEqual([[dec(hours)]]);
		expect(await rowsOf("ada", "workload.avgHours")).toEqual([[dec(avg)]]);
	});

	// With no order and no limit, groups come in key order (code point), as in the oracle.
	it("tasks by status for Grace: only the design team's projects", async () => {
		const expected = await sql(
			`SELECT t.status, count(*) FROM ${TASKS} WHERE ${GRACE} AND ${LAST_30} GROUP BY t.status ORDER BY t.status COLLATE "C"`,
		);
		const got = await rowsOf("grace", "overview.byStatus");
		expect(got).toEqual(expected.map(([status, n]) => [status, int(n)]));
	});

	it("how far Grace's new tasks got: each step counts the tasks that reached it", async () => {
		const steps = await one(
			`SELECT count(*), count(*) FILTER (WHERE t.status IN ('doing', 'review', 'done')),
			   count(*) FILTER (WHERE t.status IN ('review', 'done')), count(*) FILTER (WHERE t.status = 'done')
			 FROM ${TASKS} WHERE ${GRACE} AND ${LAST_30}`,
		);
		expect(await rowsOf("grace", "delivery.funnel")).toEqual([steps.map((n) => int(n))]);
	});

	it("people for Ada, last 90 days: every assignee by hours, None among them, and the total", async () => {
		const groups = await sql(
			`SELECT a.name, a.team, count(*) FILTER (WHERE t.status <> 'done'), count(*) FILTER (WHERE t.status = 'done'),
			   sum(t.hours)::text, round(sum(t.hours) / count(t.hours), 6)::text
			 FROM ${TASKS} LEFT JOIN person a ON a.id = t.assignee_id WHERE ${ADA} AND ${LAST_90}
			 GROUP BY a.name, a.team ORDER BY sum(t.hours) DESC NULLS LAST, a.name COLLATE "C" NULLS LAST`,
		);
		const total = await one(
			`SELECT count(*) FILTER (WHERE t.status <> 'done'), count(*) FILTER (WHERE t.status = 'done'),
			   sum(t.hours)::text, round(sum(t.hours) / count(t.hours), 6)::text
			 FROM ${TASKS} WHERE ${ADA} AND ${LAST_90}`,
		);
		const values = ([open, done, hours, avg]: unknown[]) => [
			int(open),
			int(done),
			dec(hours),
			dec(avg),
		];
		expect(groups.some(([name]) => name === null)).toBe(true);
		expect(await rowsOf("ada", "projects.people")).toEqual([
			...groups.map(([name, team, ...rest]) => [name, team, ...values(rest)]),
			[ALL, ALL, ...values(total)],
		]);
	});

	it("projects for Grace: her team's projects by open work, each one's share of it", async () => {
		const groups = await sql(
			`SELECT p.name, p.team, count(*) FILTER (WHERE t.status <> 'done') FROM ${TASKS}
			 WHERE ${GRACE} AND ${LAST_90} GROUP BY p.name, p.team
			 ORDER BY 3 DESC, p.name COLLATE "C"`,
		);
		const whole = groups.reduce((sum, [, , n]) => sum + BigInt(digits(n)), 0n);
		const got = await rowsOf("grace", "projects.projects");
		// The name, team, open tasks and share columns; the rate and the 90th percentile are
		// checked by the engine's own laws.
		const picked = got.map((row) => [row[0], row[1], row[2], row[6]]);
		expect(picked).toEqual([
			...groups.map(([name, team, n]) => [
				name,
				team,
				int(n),
				dec(sharePercent(BigInt(digits(n)), whole)),
			]),
			[ALL, ALL, int(whole), dec("100.000000")],
		]);
	});

	it("revenue by month and plan for Ada, last 6 months; Grace has no access", async () => {
		const months = await sql(
			`SELECT to_char(date_trunc('month', issued_on), 'YYYY-MM-DD'), plan, (sum(amount_cents) / 100.0)::numeric(14, 2)::text
			 FROM invoice WHERE org_id = 'acme' AND issued_on >= date '2026-06-01'
			 GROUP BY 1, 2 ORDER BY 1, plan COLLATE "C"`,
		);
		expect(await rowsOf("ada", "overview.revenueByPlan")).toEqual(
			months.map(([m, plan, amount]) => [m, plan, dec(amount)]),
		);
		expect(await tile("grace", "overview.revenue")).toMatchObject({ rows: [], unreadable: true });
	});
});
