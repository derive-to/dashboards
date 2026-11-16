// What a dashboard costs on real Postgres: cold and warm tiles, a drill, many viewers at once,
// and a pool too small for the load, where abandoned requests must give their connections back.
//
//   DATABASE_URL=postgres://… pnpm --filter example-acme bench:capacity [--tasks 500000]
//
// It drops and refills the database it is given: point it at a scratch one. Conditions and the
// last results are in bench/README.md; the machine and versions are printed with the results.

import { execSync } from "node:child_process";
import os from "node:os";
import { Pool } from "pg";
import { DASHBOARD, fill, serve, WIDGETS } from "./capacity-setup.ts";

const DATABASE = process.env["DATABASE_URL"];
if (DATABASE === undefined)
	throw new Error("Set DATABASE_URL to a scratch database: the bench refills it.");
const TASKS = Number(process.argv[process.argv.indexOf("--tasks") + 1] ?? 0) || 500_000;
const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const VIEWERS = ["ada", "grace", "hal"];

type Dash = ReturnType<typeof serve>;

/** One POST to the handler as a viewer; the time it took and its status. */
async function post(
	dash: Dash,
	path: string,
	person: string,
	at: { body: unknown; signal?: AbortSignal },
) {
	const { body, signal } = at;
	const started = performance.now();
	const response = await dash.handler(
		new Request(`http://bench.local/api/dashboards${path}`, {
			method: "POST",
			headers: { "content-type": "application/json", "x-person": person },
			body: JSON.stringify(body),
			...(signal === undefined ? {} : { signal }),
		}),
	);
	const json = (await response.json()) as Record<string, unknown>;
	return { ms: performance.now() - started, status: response.status, json };
}

const tile = (dash: Dash, person: string, widgetId: string, signal?: AbortSignal) =>
	post(dash, "/dashboards/tile", person, {
		body: { dashboardId: DASHBOARD, widgetId },
		...(signal === undefined ? {} : { signal }),
	});

const pct = (xs: number[], p: number) => {
	const sorted = xs.toSorted((a, b) => a - b);
	return Number(
		(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0).toFixed(1),
	);
};
const summary = (xs: number[]) => ({
	n: xs.length,
	p50: pct(xs, 0.5),
	p95: pct(xs, 0.95),
	max: pct(xs, 1),
});

/** Each tile's first answer on a fresh server and pool, then its warm times over `runs`. */
async function tiles(dash: Dash, runs: number) {
	const cold: Record<string, number> = {};
	for (const w of WIDGETS) cold[w] = Number((await tile(dash, "ada", w)).ms.toFixed(1)); // oxlint-disable-line no-await-in-loop
	const each: Record<string, number[]> = Object.fromEntries(WIDGETS.map((w) => [w, []]));
	for (let i = 0; i < runs; i++)
		for (const w of WIDGETS) each[w]?.push((await tile(dash, VIEWERS[i % 3] ?? "ada", w)).ms); // oxlint-disable-line no-await-in-loop
	const byTile = Object.fromEntries(
		Object.entries(each).map(([w, xs]) => [w, { p50: pct(xs, 0.5), p95: pct(xs, 0.95) }]),
	);
	return { cold, warm: summary(Object.values(each).flat()), byTile };
}

/** A drill from the first row of the status bars, opened `runs` times. */
async function drills(dash: Dash, runs: number) {
	const answer = (await tile(dash, "ada", "byStatus")).json as {
		drill?: { execution: string; answer: string };
	};
	if (answer.drill === undefined) throw new Error("The status tile does not drill.");
	const origin = { kind: "dashboard", dashboardId: DASHBOARD, widgetId: "byStatus", picks: {} };
	const state = {
		origin,
		execution: answer.drill.execution,
		path: [`${answer.drill.answer}#0`],
		view: { by: "breakdown" },
	};
	const times: number[] = [];
	for (let i = 0; i < runs; i++) {
		const r = await post(dash, "/dashboards/drill", "ada", { body: { state } }); // oxlint-disable-line no-await-in-loop
		if (r.status !== 200)
			throw new Error(`Drill answered ${String(r.status)}: ${JSON.stringify(r.json)}`);
		times.push(r.ms);
	}
	return summary(times);
}

/** `workers` viewers loading tiles back to back for `seconds`: throughput and latency. */
async function concurrent(dash: Dash, workers: number, seconds: number) {
	const end = performance.now() + seconds * 1000;
	const times: number[] = [];
	let failed = 0;
	await Promise.all(
		Array.from({ length: workers }, async (_v, k) => {
			for (let i = 0; performance.now() < end; i++) {
				const r = await tile(
					dash,
					VIEWERS[(k + i) % 3] ?? "ada",
					WIDGETS[i % WIDGETS.length] ?? "",
				); // oxlint-disable-line no-await-in-loop
				if (r.status === 200) times.push(r.ms);
				else failed++;
			}
		}),
	);
	return { workers, perSecond: Math.round(times.length / seconds), failed, ...summary(times) };
}

/** A pool of 2 under 40 requests that give up after 150 ms: what comes back, and what is left. */
async function saturated(pool: Pool, small: Pool) {
	const dash = serve(small, NOW);
	const results = await Promise.allSettled(
		Array.from({ length: 40 }, (_v, i) =>
			tile(dash, "ada", WIDGETS[i % WIDGETS.length] ?? "", AbortSignal.timeout(150)),
		),
	);
	const statuses: Record<string, number> = {};
	for (const r of results) {
		const key = r.status === "fulfilled" ? String(r.value.status) : "aborted";
		statuses[key] = (statuses[key] ?? 0) + 1;
	}
	await new Promise((resolve) => {
		setTimeout(resolve, 1000);
	});
	const active = await pool.query(
		"SELECT count(*)::int AS n FROM pg_stat_activity WHERE state = 'active' AND pid <> pg_backend_pid()",
	);
	const after = await tile(dash, "ada", WIDGETS[0] ?? "");
	return {
		statuses,
		stillRunning: active.rows[0].n as number,
		afterwards: after.status,
		idle: small.idleCount,
		total: small.totalCount,
	};
}

async function machine(pool: Pool) {
	const version = await pool.query("SHOW server_version");
	const settings = await pool.query(
		"SELECT name, setting FROM pg_settings WHERE name IN ('shared_buffers','work_mem','max_connections')",
	);
	const sizes = await pool.query(
		"SELECT relname, n_live_tup::int AS rows FROM pg_stat_user_tables ORDER BY relname",
	);
	return {
		date: new Date().toISOString().slice(0, 10),
		commit: execSync("git rev-parse --short HEAD").toString().trim(),
		cpu: os.cpus()[0]?.model,
		cores: os.cpus().length,
		memoryGb: Math.round(os.totalmem() / 2 ** 30),
		os: `${os.type()} ${os.release()}`,
		node: process.version,
		postgres: version.rows[0].server_version as string,
		settings: Object.fromEntries(settings.rows.map((r) => [r.name, r.setting])),
		rows: Object.fromEntries(sizes.rows.map((r) => [r.relname, r.rows])),
	};
}

const admin = new Pool({ connectionString: DATABASE, max: 2 });
await fill(admin, TASKS, NOW);
const pool = new Pool({ connectionString: DATABASE, max: 10 });
const dash = serve(pool, NOW);
const report = {
	machine: await machine(admin),
	pool: 10,
	tiles: await tiles(dash, 10),
	drill: await drills(dash, 20),
	concurrent: [
		await concurrent(dash, 1, 5),
		await concurrent(dash, 8, 5),
		await concurrent(dash, 32, 5),
	],
	saturated: await saturated(admin, new Pool({ connectionString: DATABASE, max: 2 })),
};
console.log(JSON.stringify(report, null, 2));
await pool.end();
await admin.end();
