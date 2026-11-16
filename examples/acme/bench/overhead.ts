// The M1 performance gate: library overhead per query, everything but the database.
//
//   pnpm --filter example-acme bench
//
// Each statement's rows are read once from Postgres (PGlite) and then replayed from memory,
// so the time measured is the library's own: the request's parsing and access check,
// composition, planning, the plan check, SQL building, decoding, shaping and the receipt.
// Conditions are in bench/README.md. The gate: p95 under 1 ms on the reference machine. With
// `--ci`, a regression guard for shared runners, whose tails vary several times between runs
// and whose median sits several times above the reference machine's (1.5 ms on a Node 22 runner
// against 0.4 ms there): the median (p50) must stay under 3 ms.

import { PGlite } from "@electric-sql/pglite";
import { deriveDashboards } from "derive-dashboards";
import type { QueryConnection, ReadSession, Sql } from "derive-dashboards/core";
import { foldFunctionSql, postgres } from "derive-dashboards/core/engine";
import { acmeConnection, PEOPLE } from "../src/app.ts";
import { OVERVIEW } from "../src/dashboards.ts";
import { acmeModel } from "../src/model.ts";
import { seed } from "../src/seed.ts";

const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const WARMUP = 500;
const ROUNDS = 5;
const PER_ROUND = 600;
const CI = process.argv.includes("--ci");
const LIMIT_MS = CI ? 3 : 1;

const db = new PGlite();
await db.exec(foldFunctionSql());
await seed(db, NOW.getTime());

/** Rows by statement, recorded from the real database on first sight, replayed after. */
const recorded = new Map<string, readonly (readonly unknown[])[]>();
let replaying = false;
const real = acmeConnection(db);
const keyOf = (s: Sql) => `${s.text}\u0000${JSON.stringify(s.params)}`;
/** Replays recorded rows; nothing reaches the database once every statement is recorded. */
const fromMemory: ReadSession = {
	run(statement) {
		const rows = recorded.get(keyOf(statement));
		if (rows === undefined) throw new Error("A statement was not recorded.");
		return Promise.resolve({ rows });
	},
};

function recording(live: ReadSession): ReadSession {
	return {
		async run(statement) {
			const result = await live.run(statement);
			recorded.set(keyOf(statement), result.rows);
			return result;
		},
	};
}

const replay: QueryConnection = {
	id: "main",
	dialect: postgres,
	session: async (run, fn) =>
		replaying
			? { value: await fn(fromMemory), consistency: "snapshot" }
			: real.session(run, (live) => fn(recording(live))),
};

const viewers = Object.fromEntries(Object.entries(PEOPLE).map(([id, p]) => [id, p.viewer]));
const dash = deriveDashboards({
	model: acmeModel,
	viewer: (request) => viewers[request.headers.get("x-person") ?? ""] ?? null,
	access: { can: () => true },
	connections: { main: replay },
	dashboards: [OVERVIEW],
	time: { timezone: "America/New_York" },
	now: () => NOW,
});

const asks = Object.keys(PEOPLE).flatMap((person) =>
	Object.keys(OVERVIEW.document.widgets).map((widgetId) => ({ person, widgetId })),
);

async function ask({ person, widgetId }: (typeof asks)[number]): Promise<void> {
	const response = await dash.handler(
		new Request("http://acme.test/api/dashboards/dashboards/tile", {
			method: "POST",
			headers: { "x-person": person, "content-type": "application/json" },
			body: JSON.stringify({ dashboardId: "default:overview", widgetId }),
		}),
	);
	if (!response.ok) throw new Error(`${widgetId} for ${person}: ${await response.text()}`);
	await response.arrayBuffer();
}

/** The tiles in rotation, `n` requests long. */
const rotation = (n: number) =>
	Array.from({ length: n }, (_v, i) => asks[i % asks.length]).filter((a) => a !== undefined);

for (const a of asks) await ask(a);
replaying = true;
for (const a of rotation(WARMUP)) await ask(a);
/** One round's p95, and every request's time. */
async function round(): Promise<{ p95: number; times: number[] }> {
	const times: number[] = [];
	for (const a of rotation(PER_ROUND)) {
		const started = performance.now();
		await ask(a);
		times.push(performance.now() - started);
	}
	return { p95: quantile(times, 0.95), times };
}

function quantile(values: readonly number[], q: number): number {
	const sorted = values.toSorted((x, y) => x - y);
	return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

const rounds: { p95: number; times: number[] }[] = [];
for (let i = 0; i < ROUNDS; i++) rounds.push(await round());
await db.close();

const all = rounds.flatMap((r) => r.times);
const p50 = quantile(all, 0.5);
const p95 = quantile(
	rounds.map((r) => r.p95),
	0.5,
);
const show = (ms: number) => ms.toFixed(3);
const checked = CI ? { name: "p50", value: p50 } : { name: "p95", value: p95 };
console.log(
	`${all.length} tile requests over ${asks.length} tiles and viewers, ${ROUNDS} rounds: p50 ${show(p50)} ms, p95 ${show(p95)} ms (median round), p99 ${show(quantile(all, 0.99))} ms; ${checked.name} must be under ${LIMIT_MS} ms`,
);
if (!(checked.value < LIMIT_MS)) process.exitCode = 1;
