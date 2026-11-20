import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

// Law (cache: an answer is shared only by requests that bind alike). A range that includes the
// current unit reads `now`; the cache keys it by `now` floored to `cache.quantum`. Both must
// read the same instant, so a request answered from the cache gets exactly the answer it would
// have computed. Checked on every combination of a small world: zones whose days and hours
// start off the hour, quantums that do and do not divide those units, and two requests in one
// quantum on either side of a unit's start.

/** When each zone's 4 November 2026 starts, in UTC: a day that starts on, :30 and :45 past. */
const MIDNIGHTS = {
	UTC: "2026-11-04T00:00:00Z",
	"Asia/Kolkata": "2026-11-03T18:30:00Z",
	"Asia/Kathmandu": "2026-11-03T18:15:00Z",
	"America/St_Johns": "2026-11-04T03:30:00Z",
} as const;
const QUANTUMS = [1, 60, 900, 3600, 5400];
const MINUTES_FROM_MIDNIGHT = [-50, -20, 10, 40];
const UNITS = ["hour", "day"] as const;

const over = (unit: (typeof UNITS)[number]) => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	time: {
		dimension: "task.createdAt",
		grain: unit,
		range: { last: unit === "day" ? 2 : 30, unit, includeCurrent: true },
	},
	fill: "zero",
});

/** The first and the last millisecond of the quantum `at` falls in. */
function sameQuantum(at: number, quantum: number): [Date, Date] {
	const start = Math.floor(at / (quantum * 1000)) * quantum * 1000;
	return [new Date(at), new Date(start + quantum * 1000 - 1)];
}

type Answer = { rows?: unknown; time?: unknown; receipt?: { cache: string } };

async function answerAt(handler: (r: Request) => Promise<Response>, query: object) {
	const { status, body } = await call("/query/run", "admin", { query }, { handler });
	expect(status).toBe(200);
	// SAFETY: a 200 from /query/run is a Result; `answers.test.ts` checks it against the schema.
	const answer = body as unknown as Answer;
	return { rows: answer.rows, time: answer.time, cache: answer.receipt?.cache };
}

/** A handler with an answer cache of this quantum; a new one has nothing cached. */
function cachedHandler(timezone: string, quantum: number, clock: { at: Date }) {
	const options = { ...fixtureOptions().options, time: { timezone }, now: () => clock.at };
	return deriveDashboards({ ...options, cache: { quantum } }).handler;
}

type Case = { timezone: string; midnight: string; quantum: number; minutes: number; unit: Unit };
type Unit = (typeof UNITS)[number];

const CASES: Case[] = Object.entries(MIDNIGHTS).flatMap(([timezone, midnight]) =>
	QUANTUMS.flatMap((quantum) =>
		MINUTES_FROM_MIDNIGHT.flatMap((minutes) =>
			UNITS.map((unit) => ({ timezone, midnight, quantum, minutes, unit })),
		),
	),
);

/** One request at the quantum's start, one at its end through the same cache, one fresh. */
async function check(c: Case) {
	const [first, second] = sameQuantum(Date.parse(c.midnight) + c.minutes * 60_000, c.quantum);
	const clock = { at: first };
	const cached = cachedHandler(c.timezone, c.quantum, clock);
	await answerAt(cached, over(c.unit));
	clock.at = second;
	const later = await answerAt(cached, over(c.unit));
	const own = await answerAt(cachedHandler(c.timezone, c.quantum, clock), over(c.unit));
	const same = JSON.stringify([later.rows, later.time]) === JSON.stringify([own.rows, own.time]);
	return { name: `${c.timezone} ${c.quantum}s ${c.unit} ${second.toISOString()}`, later, same };
}

describe("the cache's now", () => {
	it("is the engine's: an answer from the cache is the one the request would compute", async () => {
		const checked = await Promise.all(CASES.map((c) => check(c)));
		expect(checked.filter((c) => !c.same).map((c) => c.name)).toEqual([]);
		// The world does share answers, so the law is not met by never reading the cache.
		expect(checked.filter((c) => c.later.cache === "hit").length).toBeGreaterThan(50);
		// Three requests for each of 160 cases, on one database shared with the other test files.
	}, 60_000);
});
