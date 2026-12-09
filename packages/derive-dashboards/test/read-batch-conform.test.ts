import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProviderAnswer, ProviderRead, ReadContext } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boundedCall } from "../src/bounded";
import { queryProvider } from "../src/query-provider";
import { readBatch } from "../src/read-batch";
import { model, oracleAnswer } from "./task-oracle";

/**
 * The real read batch (`read-batch.ts`, through core's `dispatch`), driven in random orders
 * (reads asked, the timer, the host answering, failing or giving a cell that does not read, the
 * stream's end, the request going away, the stream cancelled), recorded step by step and checked
 * against specs/ReadBatch.tla with `everystate conform`: every recorded run must be a behaviour
 * of the spec. The model check proves the promises for every order; this ties the model to the
 * code. Not driven here: a group's call past its deadline (`Stopped`) and a deadline that passes
 * while a read is in flight, which the timer steps do not reach.
 */
const SPECS = fileURLToPath(new URL("../../../specs/", import.meta.url));
const CLI = join(
	dirname(createRequire(import.meta.url).resolve("everystate")),
	"../bin/everystate.mjs",
);
const WAIT = 5;
const NAMES = ["r1", "r2", "r3"] as const;
type Name = (typeof NAMES)[number];

const read = (measures: string[], maxRows: number): ProviderRead => ({
	source: "task",
	tenant: { org: "a" },
	principal: { channel: "user", viewer: { id: "u1", tenant: { org: "a" }, roles: ["admin"] } },
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	query: {
		kind: "aggregate",
		source: "task",
		measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
		dimensions: [{ id: "d1", member: "task.status" }],
	},
	lock: [],
	required: [],
	wants: { totals: false, whole: false, other: false },
	maxRows,
});

/** r1 and r2 share a key (and merge when queued together); r3 reads apart (its own cap). */
const READS: Record<Name, ProviderRead> = {
	r1: read(["task.count"], 5000),
	r2: read(["task.count", "task.done"], 5000),
	r3: read(["task.count"], 7),
};

type Step =
	| { k: "ask"; i: number; near: boolean }
	| { k: "tick" }
	| { k: "host"; n: number; how: "ok" | "fail" | "bad" }
	| { k: "close" }
	| { k: "abort" }
	| { k: "cancel" };

const steps = fc.array(
	fc.oneof(
		{
			weight: 4,
			arbitrary: fc.record({ k: fc.constant("ask" as const), i: fc.nat(2), near: fc.boolean() }),
		},
		{ weight: 3, arbitrary: fc.constant({ k: "tick" as const }) },
		{
			weight: 5,
			arbitrary: fc.record({
				k: fc.constant("host" as const),
				n: fc.nat(),
				how: fc.constantFrom("ok" as const, "fail" as const, "bad" as const),
			}),
		},
		{ weight: 1, arbitrary: fc.constant({ k: "close" as const }) },
		{ weight: 1, arbitrary: fc.constant({ k: "abort" as const }) },
		{ weight: 1, arbitrary: fc.constant({ k: "cancel" as const }) },
	),
	{ minLength: 4, maxLength: 18 },
);

type St = "idle" | "queued" | "sent" | "rerun" | "direct" | "done" | "failed";
type State = {
	st: Record<Name, St>;
	by: Record<Name, string>;
	group: Record<Name, Name[]>;
	reruns: Record<Name, number>;
	settles: Record<Name, number>;
	closed: boolean;
	aborted: boolean;
	stopper: string;
};
type Observation = { action?: string; params?: Record<string, unknown>; state: State };

type Call = {
	read: ProviderRead;
	at: ReadContext;
	resolve: (answer: ProviderAnswer) => void;
	reject: (error: unknown) => void;
	kind: "group" | "single" | "rerun" | "direct";
	names: Name[];
	done: boolean;
};

const flush = async () => {
	for (let i = 0; i < 30; i++)
		// oxlint-disable-next-line no-await-in-loop -- lets every settled promise run on
		await Promise.resolve();
};

/** A cell the `done` count does not read as: the merged answer is bad for its reader. */
function badOf(answer: ProviderAnswer): ProviderAnswer {
	return { ...answer, rows: answer.rows.map((row) => [...row.slice(0, -1), "not a count"]) };
}

const TERMINAL: ReadonlySet<St> = new Set(["done", "failed", "direct"]);

const fresh = (): State => ({
	st: { r1: "idle", r2: "idle", r3: "idle" },
	by: { r1: "none", r2: "none", r3: "none" },
	group: { r1: [], r2: [], r3: [] },
	reruns: { r1: 0, r2: 0, r3: 0 },
	settles: { r1: 0, r2: 0, r3: 0 },
	closed: false,
	aborted: false,
	stopper: "none",
});

/**
 * One run of the real batch with a scripted host, and the spec's state as the run shows it: what
 * the host was asked (which reads, in which call) and how each read's promise settled.
 */
function startRun() {
	const request = new AbortController();
	const batch = readBatch(new Request("http://app.test/", { signal: request.signal }), WAIT);
	const calls: Call[] = [];
	const contexts = new Map<ReadContext, Name>();
	const source = queryProvider({
		combines: true,
		answer: (r, at) =>
			new Promise<ProviderAnswer>((resolve, reject) => {
				calls.push({ read: r, at, resolve, reject, kind: "group", names: [], done: false });
			}),
	});
	const provider = batch.provider("main", source, model);
	const outcome = new Map<Name, { ok: boolean; reason?: unknown }>();
	const state = fresh();
	const trace: Observation[] = [{ state: structuredClone(state) }];
	const seen = { calls: 0 };
	const log = (action: string, params?: Record<string, unknown>) =>
		trace.push({
			action,
			...(params === undefined ? {} : { params }),
			state: structuredClone(state),
		});
	const settle = (name: Name, st: "done" | "failed", by: string) => {
		state.st[name] = st;
		state.by[name] = by;
		state.settles[name] += 1;
	};
	return { request, batch, calls, contexts, provider, outcome, state, trace, seen, log, settle };
}

type Run = ReturnType<typeof startRun>;

const unsettled = (run: Run, name: Name) =>
	run.state.st[name] !== "idle" && !TERMINAL.has(run.state.st[name]);

/** The reads whose own bound fired: past their deadline. */
function expired(run: Run): void {
	for (const name of NAMES) {
		const o = run.outcome.get(name);
		const code = (o?.reason as { code?: string } | undefined)?.code;
		if (o?.ok !== false || !unsettled(run, name) || code !== "QUERY_TIMEOUT") continue;
		run.settle(name, "failed", "deadline");
		run.log("Expire", { r: name });
	}
}

/** One host call as the spec names it: a rerun, a direct read, or a send of a group. */
function classify(run: Run, call: Call): void {
	const own = run.contexts.get(call.at);
	const st = own === undefined ? undefined : run.state.st[own];
	if (own !== undefined && (st === "rerun" || st === "direct")) {
		call.kind = st;
		call.names = [own];
		return;
	}
	const names: Name[] =
		own === undefined
			? NAMES.filter((n) => run.state.st[n] === "queued" && READS[n].maxRows === call.read.maxRows)
			: [own];
	call.kind = own === undefined ? "group" : "single";
	call.names = names;
	for (const n of names) {
		run.state.st[n] = "sent";
		run.state.group[n] = names;
	}
	run.log("Send", { g: names });
}

/** The host calls made since the last look. */
function sends(run: Run): void {
	for (; run.seen.calls < run.calls.length; run.seen.calls++) {
		const call = run.calls[run.seen.calls];
		if (call !== undefined) classify(run, call);
	}
}

async function ask(run: Run, step: Extract<Step, { k: "ask" }>): Promise<void> {
	const name = NAMES[step.i] ?? "r1";
	if (run.state.st[name] !== "idle") return;
	const near = step.near && !run.state.closed;
	const at: ReadContext = { signal: run.batch.signal, deadline: Date.now() + (near ? 3 : 1e9) };
	run.contexts.set(at, name);
	Promise.resolve()
		.then(() => boundedCall(at, () => run.provider.answer(READS[name], at)))
		.then(
			() => run.outcome.set(name, { ok: true }),
			(reason: unknown) => run.outcome.set(name, { ok: false, reason }),
		);
	await flush();
	if (run.state.aborted) run.settle(name, "failed", "abort");
	else if (run.state.closed) {
		run.state.st[name] = "direct";
		sends(run);
	} else run.state.st[name] = "queued";
	run.log("Ask", { r: name });
}

async function tick(run: Run): Promise<void> {
	await vi.advanceTimersByTimeAsync(WAIT);
	await flush();
	expired(run);
	sends(run);
}

/** How a group's call that failed leaves its reads: asked alone, or failed as themselves. */
function failed(run: Run, call: Call, live: readonly Name[], how: "fail" | "bad"): void {
	if (call.kind === "single") {
		for (const n of live) run.settle(n, "failed", "self");
		run.log("Fail", { g: call.names, kind: "slot" });
		return;
	}
	for (const n of live) {
		run.state.st[n] = "rerun";
		run.state.reruns[n] += 1;
	}
	run.log(how === "bad" ? "BadCell" : "Fail", {
		g: call.names,
		...(how === "bad" ? {} : { kind: "slot" }),
	});
}

/** A read asked again alone: its own answer, or its own failure. */
function rerunEnded(run: Run, live: readonly Name[], fails: boolean): void {
	const [name] = live;
	if (name === undefined) return;
	run.settle(name, fails ? "failed" : "done", fails ? "rerun" : "none");
	run.log(fails ? "RerunFail" : "RerunAnswer", { r: name });
}

/** What the run shows once the host has answered or failed `call`. */
function answered(run: Run, call: Call, live: readonly Name[], how: Step & { k: "host" }): void {
	const fails = how.how === "fail" || (how.how === "bad" && call.kind === "group");
	if (call.kind === "rerun") rerunEnded(run, live, fails);
	else if (fails) failed(run, call, live, how.how === "bad" ? "bad" : "fail");
	else {
		for (const n of live) {
			run.state.st[n] = "done";
			run.state.settles[n] += 1;
		}
		run.log("Answer", { g: call.names });
	}
}

async function host(run: Run, step: Extract<Step, { k: "host" }>): Promise<void> {
	const open = run.calls.filter((c) => !c.done);
	const call = open[step.n % Math.max(open.length, 1)];
	if (call === undefined) return;
	call.done = true;
	const answer = oracleAnswer(call.read);
	const live = call.names.filter((n) => run.state.st[n] === "sent" || run.state.st[n] === "rerun");
	if (step.how === "ok") call.resolve(answer);
	else if (step.how === "bad" && call.kind === "group") call.resolve(badOf(answer));
	else call.reject(new Error("the host failed"));
	await flush();
	if (call.kind !== "direct" && live.length > 0) answered(run, call, live, step);
	sends(run);
}

async function close(run: Run): Promise<void> {
	if (run.state.closed || run.state.aborted) return;
	run.batch.close();
	run.state.closed = true;
	run.log("Close");
	await flush();
	sends(run);
}

/** Every read still unsettled stopped with the request, as its promise shows. */
function stopped(run: Run, kind: "abort" | "cancel"): void {
	for (const name of NAMES) {
		if (!unsettled(run, name)) continue;
		if (run.outcome.get(name)?.ok !== false) throw new Error(`${name} did not stop.`);
		run.settle(name, "failed", "abort");
	}
	run.state.aborted = true;
	run.state.stopper = kind === "abort" ? "request" : "stream";
	run.log(kind === "abort" ? "Abort" : "Cancel");
}

async function stop(run: Run, kind: "abort" | "cancel"): Promise<void> {
	if (run.state.aborted) return;
	if (kind === "cancel" && run.state.closed) {
		run.batch.cancel();
		if (run.batch.signal.aborted) throw new Error("A cancel after the end stopped the reads.");
		return;
	}
	if (kind === "abort") run.request.abort(new Error("gone"));
	else run.batch.cancel();
	await flush();
	stopped(run, kind);
}

/** Runs `plan` on a fresh batch and records each step in the spec's terms. */
async function record(plan: readonly Step[]): Promise<Observation[]> {
	const run = startRun();
	vi.setSystemTime(0);
	for (const step of plan) {
		// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
		if (step.k === "ask") await ask(run, step);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "tick") await tick(run);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "host") await host(run, step);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "close") await close(run);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else await stop(run, step.k);
	}
	return run.trace;
}

function conform(trace: readonly Observation[]) {
	const dir = mkdtempSync(join(tmpdir(), "read-batch-trace-"));
	const file = join(dir, "run.jsonl");
	writeFileSync(file, trace.map((o) => JSON.stringify(o)).join("\n"));
	const run = spawnSync(
		process.execPath,
		[CLI, "conform", "-json", "-config", "ReadBatch.cfg", "-trace", file, "ReadBatch.tla"],
		{ cwd: SPECS, encoding: "utf8" },
	);
	const last = run.stdout.trim().split("\n").at(-1) ?? "";
	if (!last.startsWith("{")) throw new Error(`everystate gave no result: ${run.stderr}`);
	return JSON.parse(last) as { status: string; line?: number; message?: string };
}

describe("the read batch against specs/ReadBatch.tla", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("makes only steps the spec allows, under every order of asks, sends, answers and stops", async () => {
		await fc.assert(
			fc.asyncProperty(steps, async (plan) => {
				const trace = await record(plan);
				// On a mismatch, the message names the step the spec does not allow.
				expect(conform(trace)).toMatchObject({ status: "conforms" });
			}),
			{ numRuns: 60, seed: 2026 },
		);
	});

	it("is not a rubber stamp: a read failed for its group's failure is reported", () => {
		const idle = fresh();
		const one: State = { ...idle, st: { ...idle.st, r1: "queued" } };
		const asked: State = { ...idle, st: { ...idle.st, r1: "queued", r2: "queued" } };
		const sent: State = {
			...asked,
			st: { ...asked.st, r1: "sent", r2: "sent" },
			group: { r1: ["r1", "r2"], r2: ["r1", "r2"], r3: [] },
		};
		const mates: State = {
			...sent,
			st: { ...sent.st, r1: "failed", r2: "failed" },
			by: { ...sent.by, r1: "mate", r2: "mate" },
			settles: { ...sent.settles, r1: 1, r2: 1 },
		};
		expect(
			conform([
				{ state: idle },
				{ action: "Ask", params: { r: "r1" }, state: one },
				{ action: "Ask", params: { r: "r2" }, state: asked },
				{ action: "Send", params: { g: ["r1", "r2"] }, state: sent },
				{ action: "Fail", params: { g: ["r1", "r2"], kind: "slot" }, state: mates },
			]),
		).toMatchObject({ status: "mismatch" });
	});
});
