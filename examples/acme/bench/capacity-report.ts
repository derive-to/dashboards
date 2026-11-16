// What the capacity bench records beside its timings: the exact source it ran, the machine and
// database, and its budgets, each passed or not.

import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import os from "node:os";
import type { Pool } from "pg";

const git = (args: string) => execSync(`git ${args}`).toString();

/** The tree the bench ran: the commit, and when it had changes, a hash of them, so it can be matched. */
function source() {
	const diff = git("diff HEAD");
	const untracked = git("ls-files --others --exclude-standard").trim();
	const dirty = diff !== "" || untracked !== "";
	return {
		commit: git("rev-parse --short HEAD").trim(),
		dirty,
		...(dirty
			? {
					changes: createHash("sha256")
						.update(diff + untracked)
						.digest("hex")
						.slice(0, 16),
				}
			: {}),
	};
}

/** The machine, runtime, database settings and row counts the numbers come from. */
export async function provenance(pool: Pool) {
	const version = await pool.query<{ server_version: string }>("SHOW server_version");
	const settings = await pool.query<{ name: string; setting: string; unit: string | null }>(
		"SELECT name, setting, unit FROM pg_settings WHERE name IN ('shared_buffers','work_mem','max_connections')",
	);
	const sizes = await pool.query<{ relname: string; rows: number }>(
		"SELECT relname, n_live_tup::int AS rows FROM pg_stat_user_tables ORDER BY relname",
	);
	return {
		date: new Date().toISOString(),
		source: source(),
		cpu: os.cpus()[0]?.model,
		cores: os.cpus().length,
		memoryGb: Math.round(os.totalmem() / 2 ** 30),
		os: `${os.type()} ${os.release()}`,
		node: process.version,
		postgres: version.rows[0]?.server_version,
		settings: Object.fromEntries(settings.rows.map((r) => [r.name, `${r.setting}${r.unit ?? ""}`])),
		rows: Object.fromEntries(sizes.rows.map((r) => [r.relname, r.rows])),
	};
}

type Report = {
	tiles?: { byTile: Record<string, { p95: number }> };
	drill?: { p95: number };
	concurrent?: { workers: number; failed: number }[];
	saturated: { statuses: Record<string, number>; stillRunning: number; afterwards: number };
};

/**
 * The budgets the numbers are held to on the reference machine at a million tasks. A tile's
 * warm p95 is held per tile, so one slow tile shows by name rather than hiding in a mean.
 */
export function budgets(report: Report) {
	const tiles = Object.entries(report.tiles?.byTile ?? {}).map(([w, t]) => ({
		budget: `tile ${w}: warm p95 at most 250 ms`,
		value: t.p95,
		pass: t.p95 <= 250,
	}));
	const sat = report.saturated;
	return [
		...tiles,
		...(report.drill === undefined
			? []
			: [
					{
						budget: "drill: p95 at most 150 ms",
						value: report.drill.p95,
						pass: report.drill.p95 <= 150,
					},
				]),
		...(report.concurrent ?? []).map((c) => ({
			budget: `${String(c.workers)} viewers at once: no failed request`,
			value: c.failed,
			pass: c.failed === 0,
		})),
		{
			budget: "abandoned requests: 499, nothing still running, the next answers",
			value: sat.statuses,
			pass:
				sat.stillRunning === 0 &&
				sat.afterwards === 200 &&
				Object.keys(sat.statuses).every((k) => k === "200" || k === "499"),
		},
	];
}
