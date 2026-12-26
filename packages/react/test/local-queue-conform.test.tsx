import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TileAnswer, TileLine, TilesRequest } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DashboardsClient, DashboardsError } from "../src/client";
import type { LocalDemand, LocalTiles } from "../src/local-tiles";
import { createTileQueue } from "../src/tile-queue";
import { createTileStore } from "../src/tile-store";
import { doc, receipt } from "./fake";

/**
 * The real tile queue (`createTileQueue`) with local answers, driven in random orders, recorded
 * step by step and checked against specs/LocalQueue.tla with `everystate conform`: every recorded
 * run must be a behaviour of the spec, which also holds every promise of LocalQueue.cfg on it.
 * Steps: the viewer picking again (a new demand, the tiles whose keys it keeps, the tiles its
 * held slices claim), a local pass ending with some answers or failing, the server answering or
 * refusing one tile, one stream failing, every tile failing (busy) and the dashboard refused (a
 * version conflict, by status or on a line); local answers drawn or only checked. What a step
 * changes is read from the store (what each tile's key shows), from the client (each key asked
 * and not yet answered) and from what the queue tells (`mismatch`, with its kind checked against
 * the step). The answers held to check and the keys answered are the spec's ghosts: not logged,
 * so the spec finds them, and checks them through what is told and shown. Each run ends by
 * ending every pass and answering every stream: every tile must then show an answer or an
 * error (the spec's `Settles`, which a recorded run cannot check by itself).
 */

const SPECS = join(process.cwd(), "../../specs/");
const CLI = join(
	dirname(createRequire(join(process.cwd(), "package.json")).resolve("everystate")),
	"../bin/everystate.mjs",
);
const TILES = ["a", "b"] as const;
type Tile = (typeof TILES)[number];
const MAX_DEMANDS = 4;

type Shown = "none" | "local" | "server" | "error";
type State = {
	demand: number;
	checking: boolean;
	board: "ok" | "refused";
	pending: number[];
	key: Record<Tile, number>;
	asked: [number, Tile][];
	everAsked: [number, Tile][];
	shown: Record<Tile, Shown>;
	told: Record<Tile, number>;
};
type Observation = { action?: string; params?: Record<string, unknown>; state: State };

type Step =
	| { k: "update"; c: readonly Tile[]; keep: readonly Tile[] }
	| { k: "pass"; n: number; a: readonly Tile[]; fails: boolean }
	| { k: "line"; n: number; ok: boolean; differs: boolean }
	| { k: "stream"; n: number }
	| { k: "busy"; n: number }
	| { k: "reject"; n: number }
	| { k: "conflict"; n: number };

const tiles = fc.subarray<Tile>([...TILES]);
const steps = fc.array(
	fc.oneof(
		{
			weight: 2,
			arbitrary: fc.record({ k: fc.constant("update" as const), c: tiles, keep: tiles }),
		},
		{
			weight: 3,
			arbitrary: fc.record({
				k: fc.constant("pass" as const),
				n: fc.nat(3),
				a: tiles,
				fails: fc.boolean(),
			}),
		},
		{
			weight: 5,
			arbitrary: fc.record({
				k: fc.constant("line" as const),
				n: fc.nat(3),
				ok: fc.boolean(),
				differs: fc.boolean(),
			}),
		},
		{ weight: 1, arbitrary: fc.record({ k: fc.constant("stream" as const), n: fc.nat(3) }) },
		{ weight: 1, arbitrary: fc.record({ k: fc.constant("busy" as const), n: fc.nat(3) }) },
		{ weight: 1, arbitrary: fc.record({ k: fc.constant("reject" as const), n: fc.nat(3) }) },
		{ weight: 1, arbitrary: fc.record({ k: fc.constant("conflict" as const), n: fc.nat(3) }) },
	),
	{ minLength: 3, maxLength: 18 },
);

/** A tile's answer: local or the server's, which compare the same unless `v` differs. */
const answer = (widgetId: string, v: string, by: "local" | "server"): TileAnswer => ({
	widgetId,
	columns: [{ id: "m1", role: "measure", label: "N", type: "int" }],
	rows: [[{ t: "int", v }]],
	status: "complete",
	// Which side answered: the comparison reads no query hash, the test does.
	receipt: { ...receipt, queryHash: by },
});

type Item = { value: TileLine } | { error: unknown };
/** One request for tiles: each tile's key when asked, which have answered, and its stream. */
type Request = {
	keys: Record<Tile, number>;
	tiles: Tile[];
	answered: Set<Tile>;
	open: boolean;
	push: (item: Item) => void;
};

function streamOf(r: { open: boolean }, signal: AbortSignal | undefined) {
	const queue: Item[] = [];
	let waiting:
		| { resolve: (v: IteratorResult<TileLine>) => void; reject: (e: unknown) => void }
		| undefined;
	const deliver = (item: Item, to: NonNullable<typeof waiting>) => {
		if ("error" in item) to.reject(item.error);
		else to.resolve({ value: item.value, done: false });
	};
	const push = (item: Item) => {
		const to = waiting;
		waiting = undefined;
		if (to === undefined) queue.push(item);
		else deliver(item, to);
	};
	signal?.addEventListener("abort", () => {
		r.open = false;
		push({ error: new DOMException("The request was ended.", "AbortError") });
	});
	const iterator: AsyncIterator<TileLine> = {
		next: () =>
			new Promise((resolve, reject) => {
				const item = queue.shift();
				if (item === undefined) waiting = { resolve, reject };
				else deliver(item, { resolve, reject });
			}),
	};
	return { push, stream: { [Symbol.asyncIterator]: () => iterator } };
}

const flush = async () => {
	for (let round = 0; round < 4; round++) {
		for (let i = 0; i < 30; i++)
			// oxlint-disable-next-line no-await-in-loop -- lets every settled promise run on
			await Promise.resolve();
		vi.advanceTimersByTime(20);
	}
};

function startRun(checking: boolean, inTwoParts: boolean) {
	const requests: Request[] = [];
	type Pass = {
		d: number;
		missing: readonly Tile[];
		claimed: readonly Tile[];
		settle: (answers: Map<string, TileAnswer> | Error) => void;
	};
	const passes: Pass[] = [];
	const told: Record<Tile, number> = { a: 0, b: 0 };
	const key: Record<Tile, number> = { a: 0, b: 0 };
	// The kind each mismatch told must be, by the step that tells it; any other is counted.
	const kinds = { expected: "refused" as "answer" | "refused", wrong: 0 };
	let demand = 0;
	let claims: readonly Tile[] = [];
	let claimed: readonly Tile[] = [];
	const client = {
		tiles: (body: TilesRequest, signal?: AbortSignal) => {
			const r: Request = {
				keys: { ...key },
				tiles: [...body.tiles, ...(body.after ?? [])].map((t) => t.widgetId as Tile),
				answered: new Set<Tile>(),
				open: true,
				push: () => {
					// Replaced by the stream's own, below.
				},
			};
			const { push, stream } = streamOf(r, signal);
			r.push = push;
			requests.push(r);
			return stream;
		},
	} as unknown as DashboardsClient;
	const local = {
		checking: () => checking,
		claims: (d: LocalDemand) => {
			claimed = d.missing.filter((w): w is Tile => claims.includes(w as Tile));
			return new Set(claimed);
		},
		answer: (d: LocalDemand) =>
			new Promise<Map<string, TileAnswer>>((resolve, reject) => {
				passes.push({
					d: demand,
					missing: d.missing as Tile[],
					claimed,
					settle: (answers) => {
						if (answers instanceof Error) reject(answers);
						else resolve(answers);
					},
				});
			}),
		mismatch: (m: { widgetId: string; kind: string }) => {
			// The same answer is a comparison, not a mismatch: the spec counts what is told.
			if (m.kind === "same") return;
			told[m.widgetId as Tile] += 1;
			if (m.kind !== kinds.expected) kinds.wrong += 1;
		},
		stop: () => {
			// No read of slices to end.
		},
		inspect: () => ({ flight: undefined, held: undefined, fresh: false, refused: undefined }),
		arrived: () => () => {
			// No slices arrive here: the spec's local pass is the one that reads them.
		},
	} as unknown as LocalTiles;
	const store = createTileStore(() => {
		// The test reads the store itself.
	});
	const queue = createTileQueue(store, () => client, local);
	const state: State = {
		demand: 0,
		checking,
		board: "ok",
		pending: [],
		key: { a: 0, b: 0 },
		asked: [],
		everAsked: [],
		shown: { a: "none", b: "none" },
		told: { a: 0, b: 0 },
	};
	const trace: Observation[] = [{ state: structuredClone(state) }];
	/** A pick: the tiles in `keep` keep their keys (their query is the same), the rest get new ones. */
	const update = (c: readonly Tile[], keep: readonly Tile[]) => {
		demand++;
		claims = c;
		for (const t of TILES)
			if (!keep.includes(t)) {
				key[t] = demand;
				told[t] = 0;
			}
		const picks = { n: { op: "equals" as const, values: [String(demand)] } };
		queue.update({
			keys: new Map(TILES.map((t) => [t, `${t}-${String(key[t])}`])),
			body: { dashboardId: "d", picks },
			priority: () => ({}),
			inTwoParts,
			local: { dashboardId: "d", doc, widgets: [...TILES], picks, source: undefined },
		});
	};
	return { requests, passes, told, key, kinds, store, state, trace, update, demand: () => demand };
}
type Run = ReturnType<typeof startRun>;

/** Each tile of a request still to answer. */
const outstanding = (r: Request) => (r.open ? r.tiles.filter((t) => !r.answered.has(t)) : []);
const live = (run: Run) => run.requests.filter((r) => outstanding(r).length > 0);

/** What the store, the client and the queue show now, written into the spec's terms. */
function observe(run: Run, board: State["board"]) {
	const { state } = run;
	const d = run.demand();
	state.demand = d;
	state.board = board;
	state.pending = [...new Set(run.passes.map((p) => p.d))];
	state.key = { ...run.key };
	const pairs = (r: Request, ts: readonly Tile[]) => ts.map((t): [number, Tile] => [r.keys[t], t]);
	state.asked = run.requests.flatMap((r) => pairs(r, outstanding(r)));
	state.everAsked = run.requests.flatMap((r) => pairs(r, r.tiles));
	for (const t of TILES) {
		// Only this key's own answer: not the widget's last one, shown while this one loads.
		const result = run.store.shown(t, `${t}-${String(run.key[t])}`, "no source");
		state.shown[t] =
			result === undefined
				? "none"
				: "error" in result
					? "error"
					: (result.receipt.queryHash as "local" | "server");
	}
	state.told = { ...run.told };
}

type Recorder = (
	action: string,
	params?: Record<string, unknown>,
	now?: State["board"],
) => State["board"];

/** Logs a step: what it changed, as the spec reads it. */
const recorder =
	(run: Run, board: State["board"]): Recorder =>
	(action, params, now = board) => {
		observe(run, now);
		run.trace.push({ action, ...(params && { params }), state: structuredClone(run.state) });
		return now;
	};

/** A local pass ends: with answers for some tiles (only those it claimed, drawing), or failing. */
async function endPass(run: Run, step: Extract<Step, { k: "pass" }>, record: Recorder) {
	const pass = run.passes[step.n % Math.max(run.passes.length, 1)];
	// No step to take: null, and nothing is logged.
	if (pass === undefined) return null;
	run.passes.splice(run.passes.indexOf(pass), 1);
	const mine = step.a.filter((t) => pass.missing.includes(t));
	const a = run.state.checking ? mine : mine.filter((t) => pass.claimed.includes(t));
	const given = step.fails ? [] : a;
	pass.settle(
		step.fails ? new Error("no slices") : new Map(given.map((t) => [t, answer(t, "1", "local")])),
	);
	await flush();
	return record("PassEnd", { d: pass.d, A: [...given] });
}

/** The server answers or refuses a request's next tile; the request ends after its last. */
async function line(run: Run, r: Request, step: Extract<Step, { k: "line" }>, record: Recorder) {
	const t = outstanding(r)[0] as Tile;
	const i = r.tiles.indexOf(t);
	r.answered.add(t);
	run.kinds.expected = step.ok ? "answer" : "refused";
	r.push({
		value: step.ok
			? { i, ok: true, result: answer(t, step.differs ? "2" : "1", "server") }
			: { i, ok: false, error: { code: "FORBIDDEN", message: "Not this tile." } },
	});
	if (outstanding(r).length === 0) r.push({ value: { done: true } });
	await flush();
	return record("Line", { k: r.keys[t], t, ok: step.ok, differs: step.differs });
}

/** The server refuses the dashboard on a line of a stream (a version conflict), not by status. */
async function conflict(run: Run, r: Request, record: Recorder) {
	const t = outstanding(r)[0] as Tile;
	run.kinds.expected = "refused";
	r.push({
		value: {
			i: r.tiles.indexOf(t),
			ok: false,
			error: { code: "VERSION_CONFLICT", message: "Newer." },
		},
	});
	await flush();
	return record("Reject", undefined, "refused");
}

/** A request fails: its own stream (offline), every tile (busy), or the dashboard (a conflict). */
const FAILURES = {
	stream: () => new Error("offline"),
	busy: () => new DashboardsError(429, { code: "TILES_BUSY", message: "Busy." }),
	reject: () => new DashboardsError(409, { code: "VERSION_CONFLICT", message: "Newer." }),
} as const;

async function failRequest(run: Run, r: Request, k: keyof typeof FAILURES, record: Recorder) {
	const P = outstanding(r).map((t) => [r.keys[t], t]);
	run.kinds.expected = "refused";
	if (k === "stream") r.open = false;
	r.push({ error: FAILURES[k]() });
	await flush();
	if (k === "stream") return record("FailStream", { P });
	return k === "busy" ? record("FailAll") : record("Reject", undefined, "refused");
}

async function apply(run: Run, step: Step, board: State["board"]) {
	const record = recorder(run, board);
	if (step.k === "update") {
		if (run.demand() >= MAX_DEMANDS) return null;
		// The first pick has no keys to keep.
		const keep = run.demand() === 0 ? [] : step.keep;
		run.update(step.c, keep);
		await flush();
		return record("Update", { c: [...step.c], K: [...keep] }, "ok");
	}
	if (step.k === "pass") return endPass(run, step, record);
	const r = live(run)[step.n % Math.max(live(run).length, 1)];
	if (r === undefined) return null;
	if (step.k === "line") return line(run, r, step, record);
	return step.k === "conflict" ? conflict(run, r, record) : failRequest(run, r, step.k, record);
}

/**
 * The viewer stops picking: every pass ends with no answers and every stream answers each tile
 * it was asked for, until nothing is left. What the queue then shows is its settled state.
 */
async function drain(run: Run, board: State["board"]) {
	let now = board;
	for (let round = 0; round < 40; round++) {
		const step: Step | undefined =
			run.passes.length > 0
				? { k: "pass", n: 0, a: [], fails: false }
				: live(run).length > 0
					? { k: "line", n: 0, ok: true, differs: false }
					: undefined;
		if (step === undefined) return now;
		// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
		now = (await apply(run, step, now)) ?? now;
	}
	throw new Error("The queue did not settle in 40 steps.");
}

/** Runs `plan` on a fresh queue, the first step a pick, and records each step. */
async function recordRun(
	{ checking, inTwoParts }: { checking: boolean; inTwoParts: boolean },
	first: readonly Tile[],
	plan: readonly Step[],
) {
	const run = startRun(checking, inTwoParts);
	let board: State["board"] = "ok";
	for (const step of [{ k: "update" as const, c: first, keep: [] }, ...plan]) {
		// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
		board = (await apply(run, step, board)) ?? board;
	}
	await drain(run, board);
	return run;
}

function conform(trace: readonly Observation[]) {
	const dir = mkdtempSync(join(tmpdir(), "local-queue-trace-"));
	const file = join(dir, "run.jsonl");
	writeFileSync(file, trace.map((o) => JSON.stringify(o)).join("\n"));
	const run = spawnSync(
		process.execPath,
		[CLI, "conform", "-json", "-config", "LocalQueueConform.cfg", "-trace", file, "LocalQueue.tla"],
		{ cwd: SPECS, encoding: "utf8" },
	);
	const last = run.stdout.trim().split("\n").at(-1) ?? "";
	if (!last.startsWith("{")) throw new Error(`everystate gave no result: ${run.stderr}`);
	return JSON.parse(last) as { status: string; line?: number; message?: string };
}

/** How a run is set: answers only checked or drawn, and a server that reads one part or two. */
const sides = fc.record({ checking: fc.boolean(), inTwoParts: fc.boolean() });

describe("the tile queue with local answers against specs/LocalQueue.tla", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout"] });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("makes only steps the spec allows, and keeps its promises", async () => {
		await fc.assert(
			fc.asyncProperty(sides, tiles, steps, async (side, first, plan) => {
				const run = await recordRun(side, first, plan);
				// On a mismatch, the result names the line the spec does not allow.
				expect(conform(run.trace)).toMatchObject({ status: "conforms" });
				// Every tile settles once the viewer stops, and each mismatch is told as what it is.
				expect(Object.values(run.state.shown)).not.toContain("none");
				expect(run.kinds.wrong).toBe(0);
			}),
			{
				numRuns: 60,
				seed: 2026_12_10,
				// The orders each guard is for, run every time: a refusal before the local pass
				// ends; an answer held to check told, then its stream failing; every tile failing
				// while a pass claims one; a kept key answered by its stream before the next pick's
				// pass ends, drawing and checking; a version conflict on a line while checking.
				examples: [
					[
						{ checking: false, inTwoParts: false },
						["a"],
						[
							{ k: "reject", n: 0 },
							{ k: "pass", n: 0, a: ["a"], fails: false },
						],
					],
					[
						{ checking: true, inTwoParts: true },
						[],
						[
							{ k: "pass", n: 0, a: ["a", "b"], fails: false },
							{ k: "line", n: 0, ok: true, differs: true },
							{ k: "stream", n: 0 },
						],
					],
					[
						{ checking: false, inTwoParts: false },
						["a"],
						[
							{ k: "busy", n: 0 },
							{ k: "pass", n: 0, a: ["a"], fails: false },
						],
					],
					[
						{ checking: false, inTwoParts: false },
						[],
						[
							{ k: "update", c: ["a", "b"], keep: ["a", "b"] },
							{ k: "line", n: 0, ok: true, differs: true },
							{ k: "pass", n: 1, a: ["a", "b"], fails: false },
						],
					],
					// Checking, the first pass ends first: only then are its tiles asked for.
					[
						{ checking: true, inTwoParts: true },
						[],
						[
							{ k: "pass", n: 0, a: [], fails: false },
							{ k: "update", c: ["a", "b"], keep: ["a", "b"] },
							{ k: "line", n: 0, ok: true, differs: true },
							{ k: "pass", n: 0, a: ["a", "b"], fails: false },
						],
					],
					[
						{ checking: true, inTwoParts: true },
						[],
						[
							{ k: "pass", n: 0, a: ["a", "b"], fails: false },
							{ k: "conflict", n: 0 },
						],
					],
				],
			},
		);
	});

	it("is not a rubber stamp: a local answer drawn while checking is reported", () => {
		const idle: State = {
			demand: 0,
			checking: true,
			board: "ok",
			pending: [],
			key: { a: 0, b: 0 },
			asked: [],
			everAsked: [],
			shown: { a: "none", b: "none" },
			told: { a: 0, b: 0 },
		};
		const picked = { ...idle, demand: 1, pending: [1], key: { a: 1, b: 1 } };
		const drawn = { ...picked, pending: [], shown: { a: "local" as const, b: "none" as const } };
		expect(
			conform([
				{ state: idle },
				{ action: "Update", params: { c: ["a"], K: [] }, state: picked },
				{ action: "PassEnd", params: { d: 1, A: ["a"] }, state: drawn },
			]),
		).not.toMatchObject({ status: "conforms" });
	});
});
