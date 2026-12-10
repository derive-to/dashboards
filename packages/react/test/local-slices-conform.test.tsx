import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { SlicesResponse, TileAnswer } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardsClient } from "../src/client";
import { DashboardsError } from "../src/errors";
import { createLocalTiles, type LocalDemand } from "../src/local-tiles";
import { doc, receipt } from "./fake";

/**
 * The real slice holder (`createLocalTiles`), driven in random orders, recorded step by step and
 * checked against specs/LocalSlices.tla with `everystate conform`: every recorded run must be a
 * behaviour of the spec. Steps: the viewer shown a dashboard (two scopes) and picks (two keys),
 * its one tile answered from the slices held or left to the server; a read of slices answered,
 * refused or failing, late ones included; the slices aging past five minutes; the dashboard
 * closing. What a step changes is read from the holder itself (`inspect`), from the client (each
 * read it was asked, and whether that read was ended) and from what `answer` drew. The engine
 * that answers a tile is replaced by one that says which read's slices it answered from: its own
 * answers are the oracle laws' (`core/laws/local-answers.laws.test.ts`).
 */

// The engine, replaced: a tile is answered from whichever slice it is given, or left unanswered.
const engine = vi.hoisted(() => ({ unanswered: false }));
vi.mock("@derive-to/dashboards-core/local", () => ({
	sliceRows: (slice: unknown) => ({
		slice,
		calendar: {},
		rows: [],
		narrowed: new Map(),
		whole: new Map(),
	}),
	localTile: (a: { widgetId: string; slice: { receipt: { queryHash: string } } }) =>
		Promise.resolve(
			engine.unanswered
				? undefined
				: {
						widgetId: a.widgetId,
						columns: [],
						rows: [],
						status: "complete",
						receipt: { ...receipt, queryHash: a.slice.receipt.queryHash },
					},
		),
}));

// The tests run in a DOM, where a module's own URL is no file: paths are the package's.
const SPECS = join(process.cwd(), "../../specs/");
const CLI = join(
	dirname(createRequire(join(process.cwd(), "package.json")).resolve("everystate")),
	"../bin/everystate.mjs",
);
const MAX_READS = 6;
const SCOPES = ["s1", "s2"] as const;
const KEYS = ["k1", "k2"] as const;
type Demand = readonly [string, string];
const NONE: Demand = ["none", "none"];

type ReadSt = "none" | "out" | "answered" | "refused" | "failed" | "aborted";
type State = {
	shown: Demand;
	flight: number;
	reads: { d: Demand; st: ReadSt }[];
	held: { id: number; d: Demand; fresh: boolean };
	refused: Demand;
	drawn: { for: Demand; from: Demand; fresh: boolean };
	replaced: boolean;
	stopped: boolean;
};
type Observation = { action?: string; params?: Record<string, unknown>; state: State };

type Step =
	| { k: "show"; scope: number; key: number; unanswered: boolean }
	| { k: "reply"; n: number; how: "answered" | "refused" | "failed" }
	| { k: "age" }
	| { k: "stop" };

const steps = fc.array(
	fc.oneof(
		{
			weight: 5,
			arbitrary: fc.record({
				k: fc.constant("show" as const),
				scope: fc.nat(1),
				key: fc.nat(1),
				unanswered: fc.boolean(),
			}),
		},
		{
			weight: 5,
			arbitrary: fc.record({
				k: fc.constant("reply" as const),
				n: fc.nat(),
				how: fc.constantFrom("answered" as const, "refused" as const, "failed" as const),
			}),
		},
		{ weight: 1, arbitrary: fc.constant({ k: "age" as const }) },
		{ weight: 1, arbitrary: fc.constant({ k: "stop" as const }) },
	),
	{ minLength: 4, maxLength: 16 },
);

/** A read the client was asked: its demand, how it is settled, and its request's signal. */
type Asked = {
	d: Demand;
	st: ReadSt;
	signal: AbortSignal | undefined;
	resolve: (r: SlicesResponse) => void;
	reject: (e: unknown) => void;
};

const flush = async () => {
	for (let i = 0; i < 30; i++)
		// oxlint-disable-next-line no-await-in-loop -- lets every settled promise run on
		await Promise.resolve();
};

/** The demand a body asks for: its dashboard is the scope, its picks the key. */
const demandOf = (body: { dashboardId: string; picks?: object }): Demand => [
	body.dashboardId,
	body.picks !== undefined && "status" in body.picks ? "k2" : "k1",
];

/** A demand as the holder is given it: dashboard `s`, picks `k`, one tile. */
const local = (s: string, k: string): LocalDemand => ({
	dashboardId: s,
	doc,
	widgets: ["w"],
	missing: ["w"],
	picks: k === "k2" ? { status: { op: "equals", values: ["open"] } } : {},
	source: undefined,
});

/** One read's answer: one slice, tagged with the read, planning the one tile on it. */
const answerOf = (id: number): SlicesResponse => ({
	slices: [
		{
			slice: { source: "t", clock: "t.at", fields: [], columns: [], range: { from: "", to: "" } },
			rows: [],
			labels: {},
			receipt: { ...receipt, queryHash: `read-${String(id)}` },
		},
	],
	tiles: [{ widgetId: "w", slice: 0, columns: [] }],
	model: { version: 1, sources: {} },
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	now: "2026-11-08T00:00:00.000Z",
	maxRows: 5000,
	filterable: [],
});

function startRun() {
	const asked: Asked[] = [];
	const client = {
		contextKey: "c",
		slices: (body: { dashboardId: string; picks?: object }, signal?: AbortSignal) =>
			new Promise<SlicesResponse>((resolve, reject) => {
				asked.push({ d: demandOf(body), st: "out", signal, resolve, reject });
			}),
	} as unknown as DashboardsClient;
	const holder = createLocalTiles(
		() => client,
		() => ({}),
	);
	const state: State = {
		shown: NONE,
		flight: 0,
		reads: Array.from({ length: MAX_READS }, () => ({ d: NONE, st: "none" as const })),
		held: { id: 0, d: NONE, fresh: false },
		refused: NONE,
		drawn: { for: NONE, from: NONE, fresh: true },
		replaced: false,
		stopped: false,
	};
	const trace: Observation[] = [{ state: structuredClone(state) }];
	// The key string of each read, learnt as it starts, to read the holder's own keys back.
	const keys = new Map<string, Demand>();
	return { asked, holder, state, trace, keys };
}
type Run = ReturnType<typeof startRun>;

/** Each read the client was asked, ended where its request's signal was. */
function observeReads(run: Run): number {
	for (const [i, read] of run.asked.entries()) {
		if (read.st === "out" && read.signal?.aborted === true) read.st = "aborted";
		run.state.reads[i] = { d: read.d, st: read.st };
	}
	const out = run.asked.findIndex((r) => r.st === "out");
	run.state.flight = out + 1;
	return out;
}

/** What the holder and the client show now, written into the spec's terms. */
function observe(run: Run, heldBefore: string | undefined): void {
	const { state, keys } = run;
	const seen = run.holder.inspect();
	const out = observeReads(run);
	if (seen.flight !== undefined && out !== -1) keys.set(seen.flight, run.asked[out]?.d ?? NONE);
	state.refused = seen.refused === undefined ? NONE : (keys.get(seen.refused) ?? NONE);
	state.held = heldNow(run, seen.held, heldBefore);
	state.held.fresh = seen.held !== undefined && seen.fresh;
}

/** The held slices as the spec has them: none, the same as before, or those of a read just answered. */
function heldNow(run: Run, key: string | undefined, before: string | undefined) {
	if (key === undefined) return { id: 0, d: NONE, fresh: false };
	return key !== before || run.state.held.id === 0 ? heldOf(run, key) : run.state.held;
}

/** The held slices: the last read of their key that answered. */
function heldOf(run: Run, key: string) {
	const d = run.keys.get(key) ?? NONE;
	const id =
		run.asked.findLastIndex((r) => r.st === "answered" && r.d[0] === d[0] && r.d[1] === d[1]) + 1;
	return { id, d, fresh: true };
}

async function show(run: Run, step: Extract<Step, { k: "show" }>) {
	const d: Demand = [SCOPES[step.scope] ?? "s1", KEYS[step.key] ?? "k1"];
	const before = run.holder.inspect().held;
	engine.unanswered = step.unanswered;
	const drawn = await run.holder.answer(local(d[0], d[1]));
	await flush();
	run.state.shown = d;
	const tile: TileAnswer | undefined = drawn.get("w");
	if (tile !== undefined) {
		const id = Number(tile.receipt.queryHash.replace("read-", ""));
		run.state.drawn = { for: d, from: run.asked[id - 1]?.d ?? NONE, fresh: run.state.held.fresh };
	}
	observe(run, before);
	run.trace.push({
		action: "Show",
		params: { d, unanswered: step.unanswered },
		state: structuredClone(run.state),
	});
}

async function reply(run: Run, step: Extract<Step, { k: "reply" }>) {
	const live = run.asked.flatMap((r, i) => (r.st === "out" || r.st === "aborted" ? [i] : []));
	const i = live[step.n % Math.max(live.length, 1)];
	const read = i === undefined ? undefined : run.asked[i];
	if (i === undefined || read === undefined) return;
	const shown = run.state.shown;
	const before = run.holder.inspect().held;
	const wasShown = run.state.held.id !== 0 && same(run.state.held.d, shown);
	settleRead(read, i + 1, step.how);
	await flush();
	if (read.st === "out") read.st = step.how;
	observe(run, before);
	const installed = run.holder.inspect().held !== before && step.how === "answered";
	if (installed) {
		run.state.held = { id: i + 1, d: read.d, fresh: true };
		run.state.replaced ||= wasShown && !same(read.d, shown);
	}
	run.trace.push({
		action: "Reply",
		params: { i: i + 1, how: step.how },
		state: structuredClone(run.state),
	});
}

const same = (a: Demand, b: Demand) => a[0] === b[0] && a[1] === b[1];

/** The client's reply to a read: its slices, a refusal, or a failure. */
function settleRead(read: Asked, id: number, how: Extract<Step, { k: "reply" }>["how"]) {
	if (how === "answered") read.resolve(answerOf(id));
	else if (how === "refused")
		read.reject(new DashboardsError(403, { code: "FORBIDDEN", message: "No." }));
	else read.reject(new Error("offline"));
}

/** A read of slices for `d`, started and under way: the spec's state after it. */
const startedRead = (reads: State["reads"], d: Demand, st: ReadSt): State["reads"] =>
	reads.map((r, i) => (i === 0 ? { d, st } : r));

function age(run: Run) {
	if (!run.state.held.fresh) return;
	vi.advanceTimersByTime(5 * 60 * 1000);
	observe(run, run.holder.inspect().held);
	run.trace.push({ action: "Age", state: structuredClone(run.state) });
}

async function stop(run: Run) {
	if (run.state.stopped) return;
	run.holder.stop();
	await flush();
	run.state.stopped = true;
	run.state.shown = NONE;
	observe(run, run.holder.inspect().held);
	run.trace.push({ action: "Stop", state: structuredClone(run.state) });
}

/** Runs `plan` on a fresh holder and records each step, up to the reads the spec bounds. */
async function record(plan: readonly Step[]): Promise<Observation[]> {
	const run = startRun();
	vi.setSystemTime(0);
	for (const step of plan) {
		if (run.state.stopped && step.k === "show") continue;
		const kept = run.trace.length;
		// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
		if (step.k === "show") await show(run, step);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "reply") await reply(run, step);
		else if (step.k === "age") age(run);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else await stop(run);
		// A run past the reads the spec bounds ends before the step that passed it.
		if (run.asked.length > MAX_READS) return run.trace.slice(0, kept);
	}
	return run.trace;
}

function conform(trace: readonly Observation[]) {
	const dir = mkdtempSync(join(tmpdir(), "local-slices-trace-"));
	const file = join(dir, "run.jsonl");
	writeFileSync(file, trace.map((o) => JSON.stringify(o)).join("\n"));
	const run = spawnSync(
		process.execPath,
		[
			CLI,
			"conform",
			"-json",
			"-config",
			"LocalSlicesConform.cfg",
			"-trace",
			file,
			"LocalSlices.tla",
		],
		{ cwd: SPECS, encoding: "utf8" },
	);
	const last = run.stdout.trim().split("\n").at(-1) ?? "";
	if (!last.startsWith("{")) throw new Error(`everystate gave no result: ${run.stderr}`);
	return JSON.parse(last) as { status: string; line?: number; message?: string };
}

describe("the slice holder against specs/LocalSlices.tla", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("makes only steps the spec allows", async () => {
		await fc.assert(
			fc.asyncProperty(steps, async (plan) => {
				// On a mismatch, the message names the step the spec does not allow.
				expect(conform(await record(plan))).toMatchObject({ status: "conforms" });
			}),
			{ numRuns: 60, seed: 2026_12_10 },
		);
	});

	it("is not a rubber stamp: slices of another scope drawn for the one shown are reported", () => {
		const idle = startRun().state;
		const asked = {
			...idle,
			shown: ["s1", "k1"] as Demand,
			flight: 1,
			reads: startedRead(idle.reads, ["s1", "k1"], "out"),
		};
		const held = {
			...asked,
			flight: 0,
			reads: startedRead(idle.reads, ["s1", "k1"], "answered"),
			held: { id: 1, d: ["s1", "k1"] as Demand, fresh: true },
		};
		const wrong = {
			...held,
			shown: ["s2", "k1"] as Demand,
			drawn: { for: ["s2", "k1"] as Demand, from: ["s1", "k1"] as Demand, fresh: true },
		};
		expect(
			conform([
				{ state: idle },
				{ action: "Show", params: { d: ["s1", "k1"], unanswered: false }, state: asked },
				{ action: "Reply", params: { i: 1, how: "answered" }, state: held },
				{ action: "Show", params: { d: ["s2", "k1"], unanswered: false }, state: wrong },
			]),
		).toMatchObject({ status: "mismatch" });
	});
});
