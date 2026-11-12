// The M1 performance gate: library overhead per query, everything but the database.
//
//   pnpm --filter example-acme bench
//
// Each statement's rows are read once from Postgres (PGlite) and then replayed from memory,
// so the time measured is the library's own: the request's parsing and access check,
// composition, planning, the plan check, SQL building, decoding, shaping and the receipt.
// Conditions are in bench/README.md. Exits 1 when p95 is 1 ms or more.
import type { QuerySource, ReadSession, Sql } from "@derive-dashboards/core";
import { foldFunctionSql, postgres } from "@derive-dashboards/core/engine";
import { PGlite } from "@electric-sql/pglite";
import { deriveDashboards } from "derive-dashboards";
import { acmeSource, PEOPLE } from "../src/app.ts";
import { OVERVIEW } from "../src/dashboards.ts";
import { acmeModel } from "../src/model.ts";
import { seed } from "../src/seed.ts";

const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const WARMUP = 300;
const RUNS = 3000;
const LIMIT_MS = 1;

const db = new PGlite();
await db.exec(foldFunctionSql());
await seed(db, NOW.getTime());

/** Rows by statement, recorded from the real database on first sight, replayed after. */
const recorded = new Map<string, readonly (readonly unknown[])[]>();
let replaying = false;
const real = acmeSource(db);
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

const replay: QuerySource = {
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
	sources: { main: replay },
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
const times: number[] = [];
for (const a of rotation(RUNS)) {
	const started = performance.now();
	await ask(a);
	times.push(performance.now() - started);
}
await db.close();

const sorted = times.toSorted((a, b) => a - b);
const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
const [p50, p95, p99] = [at(0.5), at(0.95), at(0.99)].map((ms) => ms.toFixed(3));
console.log(
	`${RUNS} tile requests over ${asks.length} tiles and viewers: p50 ${p50} ms, p95 ${p95} ms, p99 ${p99} ms (limit: p95 under ${LIMIT_MS} ms)`,
);
if (at(0.95) >= LIMIT_MS) process.exitCode = 1;
