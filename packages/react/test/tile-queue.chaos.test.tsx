import type { TileAnswer, TileLine, TilesRequest } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DashboardsClient } from "../src/client";
import { DashboardsError } from "../src/errors";
import { createTileQueue } from "../src/tile-queue";
import { createTileStore } from "../src/tile-store";
import { receipt } from "./fake";

const ENDS = [
	"done",
	"cut",
	"server",
	"network",
	"busy",
	"access",
	"version-line",
	"bad-request",
] as const;

/** How one tile stream behaves: its lines in some order, then an end, a fault or a cut. */
const plan = fc.record({
	order: fc.array(fc.nat(), { maxLength: 60 }),
	/** Lines it answers before it ends (all when past the last tile). */
	lines: fc.nat({ max: 60 }),
	/** Lines that refuse their tile. */
	refused: fc.array(fc.nat({ max: 60 }), { maxLength: 4 }),
	end: fc.constantFrom(...ENDS),
});
type Plan = typeof plan extends fc.Arbitrary<infer P> ? P : never;

/** What the test saw of the client's streams. */
type Seen = {
	/** The most streams open at once. */
	most: number;
	asked: string[][];
	/** Whether each stream has answered a tile. */
	answered: boolean[];
	open: Set<number>;
	/** Streams that started beside an open one that had answered no tile. */
	early: number[];
};

const answer = (widgetId: string): TileAnswer => ({
	widgetId,
	columns: [{ id: "m1", role: "measure", label: "N", type: "int" }],
	rows: [[{ t: "int", v: "1" }]],
	status: "complete",
	receipt,
});

const FAILURES: Partial<Record<Plan["end"], DashboardsError>> = {
	server: new DashboardsError(503, { code: "SERVER", message: "down" }),
	busy: new DashboardsError(429, { code: "BUSY", message: "slow down" }),
	access: new DashboardsError(403, { code: "FORBIDDEN", message: "no" }),
	"bad-request": new DashboardsError(400, { code: "BAD_REQUEST", message: "bad" }),
};

type Step =
	| { kind: "line"; line: TileLine }
	| { kind: "last"; line: TileLine }
	| { kind: "done" }
	| { kind: "cut" }
	| { kind: "throw"; error: Error };

/** The nth line of a stream by its plan: a tile's answer or refusal, else how the stream ends. */
function stepOf(p: Plan, n: number, i: number, widgetId: string): Step {
	if (n < p.lines)
		return {
			kind: "line",
			line: p.refused.includes(n)
				? { i, ok: false, error: { code: "QUERY_FAILED", message: "no" } }
				: { i, ok: true, result: answer(widgetId) },
		};
	if (p.end === "cut" || p.end === "done") return { kind: p.end };
	if (p.end === "version-line")
		return {
			kind: "last",
			line: { i, ok: false, error: { code: "VERSION_CONFLICT", message: "newer" } },
		};
	return { kind: "throw", error: FAILURES[p.end] ?? new TypeError("fetch failed") };
}

/** Every tile a request asks for, in both its parts. */
const tilesOf = ({ tiles, after = [] }: TilesRequest) => [...tiles, ...after];

type Stream = {
	s: fc.Scheduler;
	at: number;
	plan: Plan;
	order: readonly number[];
	request: TilesRequest;
	signal: AbortSignal | undefined;
	seen: Seen;
};

/** A stream's lines from the nth on, each after a step the scheduler orders. */
async function* linesFrom(stream: Stream, n: number): AsyncGenerator<TileLine> {
	const i = stream.order[n];
	if (i === undefined) {
		yield { done: true };
		return;
	}
	await stream.s.schedule(Promise.resolve(), `stream ${String(stream.at)} line ${String(i)}`);
	if (stream.signal?.aborted === true) throw new DOMException("aborted", "AbortError");
	const step = stepOf(stream.plan, n, i, tilesOf(stream.request)[i]?.widgetId ?? "");
	if (step.kind === "throw") throw step.error;
	if (step.kind === "cut") return;
	if (step.kind === "done") {
		yield { done: true };
		return;
	}
	stream.seen.answered[stream.at] = true;
	yield step.line;
	if (step.kind === "line") yield* linesFrom(stream, n + 1);
}

/** A client whose streams follow the plans in turn. An aborted stream closes at once, as a fetch does. */
function chaosClient(s: fc.Scheduler, plans: readonly Plan[], seen: Seen): DashboardsClient {
	let calls = 0;
	const tiles = (request: TilesRequest, signal?: AbortSignal): AsyncIterable<TileLine> => {
		const at = calls;
		calls += 1;
		const p = plans[at % plans.length] ?? { order: [], lines: 99, refused: [], end: "done" };
		seen.asked.push(tilesOf(request).map((t) => t.widgetId));
		seen.answered.push(false);
		if ([...seen.open].some((other) => seen.answered[other] !== true)) seen.early.push(at);
		seen.open.add(at);
		seen.most = Math.max(seen.most, seen.open.size);
		const close = () => {
			seen.open.delete(at);
		};
		signal?.addEventListener("abort", close, { once: true });
		const order = tilesOf(request)
			.map((_, i) => i)
			.toSorted((a, b) => (p.order[a] ?? a) - (p.order[b] ?? b));
		const lines = linesFrom({ s, at, plan: p, order, request, signal, seen }, 0);
		return {
			async *[Symbol.asyncIterator]() {
				try {
					yield* lines;
				} finally {
					close();
				}
			},
		};
	};
	// SAFETY: the queue calls only `tiles`.
	return { tiles } as unknown as DashboardsClient;
}

const keysOf = (n: number, tag: string) =>
	new Map(Array.from({ length: n }, (_, i) => [`w${String(i)}`, `${tag}:k${String(i)}`] as const));

const turn = (ms = 0) =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

/** Runs the scheduler's steps, and the steps they start, until none is left. */
async function drain(s: fc.Scheduler, rounds = 1000): Promise<void> {
	await s.waitIdle();
	await turn();
	if (s.count() > 0 && rounds > 0) return drain(s, rounds - 1);
	await turn(20);
}

type Run = {
	s: fc.Scheduler;
	plans: readonly Plan[];
	n: number;
	next: number | undefined;
	lead: number | undefined;
	midway: "none" | "update" | "grow" | "stop" | "jump";
	/** The server reads a request in two parts. */
	inTwoParts: boolean;
};

/** One board's tiles through the queue, with faults, and what happened. */
async function chaos({ s, plans, n, next, lead, midway, inTwoParts }: Run) {
	const seen: Seen = { most: 0, asked: [], answered: [], open: new Set(), early: [] };
	let stopped = false;
	const writesAfterStop: string[] = [];
	const store = createTileStore(() => {});
	const put = store.put;
	store.put = (widgetId, key, result) => {
		if (stopped) writesAfterStop.push(key);
		put(widgetId, key, result);
	};
	const queue = createTileQueue(store, () => chaosClient(s, plans, seen));
	// The tile a person looks at.
	let looked = lead;
	const demandOf = (keys: ReadonlyMap<string, string>) => ({
		keys,
		body: { dashboardId: "d" },
		inTwoParts,
		priority: () => ({ leadWidget: looked === undefined ? undefined : `w${String(looked)}` }),
	});
	let keys = keysOf(n, "a");
	queue.update(demandOf(keys));
	// Something happens part way: the filters change (new keys), or the board goes.
	const happen = () => {
		// New filters ask for other tiles; a layout change keeps some and adds or drops others.
		if ((midway === "update" || midway === "grow") && next !== undefined) {
			keys = keysOf(next, midway === "update" ? "b" : "a");
			queue.update(demandOf(keys));
		}
		if (midway === "jump") {
			looked = next;
			queue.rank();
		}
		if (midway === "stop") {
			stopped = true;
			queue.stop();
		}
	};
	void s.schedule(Promise.resolve(), "midway").then(happen);
	await drain(s);
	const wanted = stopped ? [] : [...keys.values()];
	return {
		seen,
		writesAfterStop,
		stranded: wanted.filter((key) => !store.has(key)),
		stillAsked: wanted.filter((key) => queue.asking(key)),
	};
}

/** The streams open at once, by whether the server reads a request in two parts. */
const mostOf = (inTwoParts: boolean) => (inTwoParts ? 1 : 2);

describe("the tile queue under faults", () => {
	it("never strands a tile, never runs more than one stream (two where the server reads no second part, the second only beside one that answered), and writes nothing once stopped", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.scheduler(),
				fc.array(plan, { minLength: 1, maxLength: 6 }),
				fc.integer({ min: 1, max: 70 }),
				fc.option(fc.integer({ min: 0, max: 70 }), { nil: undefined }),
				fc.option(fc.integer({ min: 0, max: 69 }), { nil: undefined }),
				fc.constantFrom("none", "update", "grow", "stop", "jump"),
				fc.boolean(),
				async (s, plans, n, next, lead, midway, inTwoParts) => {
					const run = await chaos({ s, plans, n, next, lead, midway, inTwoParts });
					expect(run.seen.most).toBeLessThanOrEqual(mostOf(inTwoParts));
					expect(run.seen.early).toEqual([]);
					expect(run.writesAfterStop).toEqual([]);
					// No tile is stranded: each wanted tile has an answer or a refusal, and none is still asked.
					expect(run.stranded).toEqual([]);
					expect(run.stillAsked).toEqual([]);
				},
			),
			{ numRuns: 400, seed: 20261210 },
		);
	});
});
