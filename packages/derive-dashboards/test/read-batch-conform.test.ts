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
import { model, oracleAnswer, taskRead } from "./task-oracle";

/**
 * The real read batch (`read-batch.ts`, through core's `dispatch`), driven in random orders,
 * recorded step by step and checked against specs/ReadBatch.tla with `everystate conform`: every
 * recorded run must be a behaviour of the spec. Two hosts: one asked a read per call (`answer`)
 * and one asked every read of a send in one call (`answerMany`). Steps: reads asked (with a
 * deadline before the send, a deadline while in flight, or none to speak of), time passing, the
 * host answering, failing whole, failing one slot or giving a merged answer a cell that does not
 * read, the stream's end, the request going away and the stream cancelled. Each recorded step is
 * checked against what the run did (the host's calls, which reads each held, and how each read's
 * promise settled), and the run ends with every read's outcome as recorded. Not driven: a group's
 * call stopped past its deadline while its reads still wait (their own bounds, at the same
 * instant, settle them first).
 */
const SPECS = fileURLToPath(new URL("../../../specs/", import.meta.url));
const CLI = join(
	dirname(createRequire(import.meta.url).resolve("everystate")),
	"../bin/everystate.mjs",
);
const WAIT = 5;
const NAMES = ["r1", "r2", "r3"] as const;
type Name = (typeof NAMES)[number];

/** Deadlines off the whole milliseconds the batch's timer fires on, so no two land at once. */
const DEADLINE = { near: 3.5, mid: 20.5, far: 1e9 } as const;

/** r1 and r2 share a key (and merge when queued together); r3 reads apart (its own cap). */
const READS: Record<Name, ProviderRead> = {
	r1: taskRead(["task.count"]),
	r2: taskRead(["task.count", "task.done"]),
	r3: taskRead(["task.count"], 7),
};

type How = "ok" | "fail" | "slot" | "bad";
type Step =
	| { k: "ask"; i: number; deadline: keyof typeof DEADLINE }
	| { k: "tick" }
	| { k: "wait" }
	| { k: "host"; n: number; how: How }
	| { k: "close" }
	| { k: "abort" }
	| { k: "cancel" };

const steps = fc.array(
	fc.oneof(
		{
			weight: 4,
			arbitrary: fc.record({
				k: fc.constant("ask" as const),
				i: fc.nat(2),
				deadline: fc.constantFrom("near" as const, "mid" as const, "far" as const),
			}),
		},
		{ weight: 3, arbitrary: fc.constant({ k: "tick" as const }) },
		{ weight: 1, arbitrary: fc.constant({ k: "wait" as const }) },
		{
			weight: 5,
			arbitrary: fc.record({
				k: fc.constant("host" as const),
				n: fc.nat(),
				how: fc.constantFrom<How>("ok", "fail", "slot", "bad"),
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

/**
 * One host call: `many` (a send's reads, `answerMany`), `merged` (a merged read through
 * `answer`), `lone` (a read alone in its send), `rerun` or `direct`.
 */
type Call = {
	reads: readonly ProviderRead[];
	at: ReadContext;
	resolve: (answer: unknown) => void;
	reject: (error: unknown) => void;
	kind: "many" | "merged" | "lone" | "rerun" | "direct";
	/** The reads of each group the call holds, in the call's order. */
	groups: Name[][];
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

const TERMINAL: ReadonlySet<St> = new Set(["done", "failed"]);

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
function startRun(many: boolean) {
	const request = new AbortController();
	const batch = readBatch(new Request("http://app.test/", { signal: request.signal }), WAIT);
	const calls: Call[] = [];
	const held = <T>(reads: readonly ProviderRead[], at: ReadContext, kind: Call["kind"]) =>
		new Promise<T>((resolve, reject) => {
			const give = (value: unknown) => {
				// SAFETY: the test gives each call what its host would: an answer, or a list of them.
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion
				resolve(value as T);
			};
			calls.push({ reads, at, resolve: give, reject, kind, groups: [], done: false });
		});
	const source = queryProvider({
		combines: true,
		answer: (r, at) => held([r], at, "lone"),
		...(many ? { answerMany: (reads, at) => held(reads, at, "many") } : {}),
	});
	const provider = batch.provider("main", source, model);
	const outcome = new Map<Name, { ok: boolean; value?: unknown; reason?: unknown }>();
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
	return { request, batch, calls, provider, outcome, state, trace, seen, log, settle };
}

type Run = ReturnType<typeof startRun>;

const unsettled = (run: Run, name: Name) =>
	run.state.st[name] !== "idle" && !TERMINAL.has(run.state.st[name]);

/**
 * The read's promise settled as the step says, or the run is not what it records; an answer is
 * the read's own, as the host gives it asked alone.
 */
function settledAs(run: Run, name: Name, ok: boolean): void {
	const o = run.outcome.get(name);
	if (o?.ok !== ok) throw new Error(`${name} was to ${ok ? "answer" : "fail"}, and did not.`);
	const own = oracleAnswer(READS[name]);
	if (ok && JSON.stringify(o.value) !== JSON.stringify({ rows: own.rows }))
		throw new Error(`${name} was answered with another read's cells.`);
}

/** Each of `live` was asked again alone: the host saw a call of that read itself. */
function askedAlone(run: Run, live: readonly Name[]): void {
	const asked = new Set(
		run.calls
			.slice(run.seen.calls)
			.filter((c) => c.kind !== "many")
			.map((c) => NAMES.find((n) => READS[n] === c.reads[0])),
	);
	for (const name of live)
		if (!asked.has(name)) throw new Error(`${name} was not asked again alone.`);
}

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

/** The reads a sent read stands for: the queued reads of its key (r3 reads apart). */
const namesOf = (run: Run, r: ProviderRead): Name[] =>
	NAMES.filter((n) => run.state.st[n] === "queued" && READS[n].maxRows === r.maxRows);

/** One host call as the spec names it; the groups it sent. */
function classify(run: Run, call: Call): Name[][] {
	// A call of one asked read is that read's own (its attempt, or straight to the host); the batch
	// gives the host its own context, so the read, not the context, says whose it is.
	const [only] = call.reads;
	const own = call.kind === "many" ? undefined : NAMES.find((n) => READS[n] === only);
	const st = own === undefined ? undefined : run.state.st[own];
	if (own !== undefined && (st === "rerun" || st === "direct")) {
		call.kind = st;
		call.groups = [[own]];
		return [];
	}
	if (own === undefined && call.kind === "lone") call.kind = "merged";
	call.groups = own === undefined ? call.reads.map((r) => namesOf(run, r)) : [[own]];
	call.reads.forEach((r, i) => {
		// The sent read is its group's: their measures, once each.
		const names = call.groups[i] ?? [];
		const union = new Set(names.flatMap((n) => READS[n].query.measures.map((m) => m.measure)));
		const sent = new Set(r.query.measures.map((m) => m.measure));
		if (union.size !== sent.size || [...union].some((m) => !sent.has(m)))
			throw new Error(`A sent read does not hold its group's measures: ${names.join(", ")}.`);
	});
	return call.groups;
}

/** A group of a send: its reads marked sent, each with the group it went in. */
function markSent(run: Run, names: Name[]): void {
	for (const n of names) {
		run.state.st[n] = "sent";
		run.state.group[n] = names;
	}
}

/** The host calls made since the last look; each group sent is logged unless `quiet`. */
function sends(run: Run, quiet = false): Name[][] {
	const sent: Name[][] = [];
	for (; run.seen.calls < run.calls.length; run.seen.calls++) {
		const call = run.calls[run.seen.calls];
		if (call === undefined) continue;
		const groups = classify(run, call);
		sent.push(...groups);
		for (const g of groups) {
			markSent(run, g);
			if (!quiet) run.log("Send", { g });
		}
	}
	return sent;
}

async function ask(run: Run, step: Extract<Step, { k: "ask" }>): Promise<void> {
	const name = NAMES[step.i] ?? "r1";
	if (run.state.st[name] !== "idle") return;
	// A read straight to the host is bounded too; a far deadline keeps its steps apart.
	const deadline = run.state.closed ? DEADLINE.far : DEADLINE[step.deadline];
	const at: ReadContext = { signal: run.batch.signal, deadline: Date.now() + deadline };
	Promise.resolve()
		.then(() => boundedCall(at, () => run.provider.answer(READS[name], at)))
		.then(
			(value) => run.outcome.set(name, { ok: true, value }),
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

/** Time passes a millisecond at a time, each step's deadlines and sends logged in order. */
async function pass(run: Run, ms: number): Promise<void> {
	for (let i = 0; i < ms; i++) {
		// oxlint-disable-next-line no-await-in-loop -- one millisecond after another
		await vi.advanceTimersByTimeAsync(1);
		// oxlint-disable-next-line no-await-in-loop -- in order
		await flush();
		expired(run);
		sends(run);
	}
}

/** What the host gives `call` for `how`: answers, a failure of the call, one slot's failure, a bad cell. */
function reply(call: Call, how: How): void {
	const answers = call.reads.map((r) => oracleAnswer(r));
	const [first] = answers;
	if (how === "fail") call.reject(new Error("the host failed"));
	else if (call.kind === "many")
		call.resolve(
			answers.map((a, i) => {
				const merged = (call.groups[i]?.length ?? 0) > 1;
				if (i === 0 && how === "slot") return new Error("this slot failed");
				return i === 0 && how === "bad" && merged ? badOf(a) : a;
			}),
		);
	// A call of one read: a slot's failure is its call's failure; a bad cell spoils a merged read.
	else if (how === "slot") call.reject(new Error("the host failed"));
	else call.resolve(how === "bad" && call.kind === "merged" && first ? badOf(first) : first);
}

type Outcome = "answer" | "self" | "rerun";

/** One group of a send ended: answered, failed as itself, or each of its reads asked alone. */
function groupEnded(
	run: Run,
	names: readonly Name[],
	outcome: Outcome,
	step: [string, string?],
): void {
	const live = names.filter((n) => run.state.st[n] === "sent");
	if (live.length === 0) return;
	if (outcome === "rerun") askedAlone(run, live);
	for (const n of live) {
		if (outcome === "rerun") {
			run.state.st[n] = "rerun";
			run.state.reruns[n] += 1;
		} else {
			settledAs(run, n, outcome === "answer");
			if (outcome === "self") run.settle(n, "failed", "self");
			else {
				run.state.st[n] = "done";
				run.state.settles[n] += 1;
			}
		}
	}
	const [action, kind] = step;
	run.log(action, { g: names, ...(kind === undefined ? {} : { kind }) });
}

/** What `how` does to the group at `i` of a send's call. */
function outcomeOf(call: Call, i: number, how: How): [Outcome, [string, string?]] {
	const merged = (call.groups[i]?.length ?? 0) > 1;
	if (how === "fail") return failedCall(merged, call.kind === "many");
	if (i > 0 || how === "ok") return ["answer", ["Answer"]];
	if (how === "slot") return [merged ? "rerun" : "self", ["Fail", "slot"]];
	return merged ? ["rerun", ["BadCell"]] : ["answer", ["Answer"]];
}

/** A call that failed: a merged group, or any group of an `answerMany` call, is asked alone. */
function failedCall(merged: boolean, many: boolean): [Outcome, [string, string?]] {
	return [merged || many ? "rerun" : "self", ["Fail", many ? "whole" : "slot"]];
}

/** A read asked again alone, or straight to the host after the end: its own answer or failure. */
function aloneEnded(run: Run, call: Call, fails: boolean): void {
	const [[name] = []] = call.groups;
	if (name === undefined || run.state.st[name] !== call.kind) return;
	settledAs(run, name, !fails);
	const why = call.kind === "rerun" ? "rerun" : "self";
	run.settle(name, fails ? "failed" : "done", fails ? why : "none");
	const action = call.kind === "rerun" ? (fails ? "RerunFail" : "RerunAnswer") : "DirectEnd";
	run.log(action, { r: name });
}

async function host(run: Run, step: Extract<Step, { k: "host" }>): Promise<void> {
	const open = run.calls.filter((c) => !c.done);
	const call = open[step.n % Math.max(open.length, 1)];
	if (call === undefined) return;
	call.done = true;
	reply(call, step.how);
	await flush();
	if (call.kind === "rerun" || call.kind === "direct")
		aloneEnded(run, call, step.how === "fail" || step.how === "slot");
	else
		for (const [i, names] of call.groups.entries()) {
			const [outcome, action] = outcomeOf(call, i, step.how);
			groupEnded(run, names, outcome, action);
		}
	sends(run);
}

async function close(run: Run): Promise<void> {
	if (run.state.closed || run.state.aborted) return;
	run.batch.close();
	run.state.closed = true;
	await flush();
	// What was queued is sent at once: the end's own step.
	const parts = sends(run, true);
	run.log("Close", { parts });
}

/** Every read still unsettled stopped with the request, as its promise shows. */
function stopped(run: Run, kind: "abort" | "cancel"): void {
	for (const name of NAMES) {
		if (!unsettled(run, name)) continue;
		settledAs(run, name, false);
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

/** What a read's promise says, against what the run recorded for it. */
function drift(st: St, o: { ok: boolean } | undefined): string | undefined {
	if (st === "done") return o?.ok === true ? undefined : "done, not answered";
	if (st === "failed") return o?.ok === false ? undefined : "failed, not refused";
	return st === "idle" ? undefined : "left unsettled";
}

/** Every read the run says settled settled so, and none it says waits has settled. */
function drained(run: Run): void {
	for (const name of NAMES) {
		const wrong = drift(run.state.st[name], run.outcome.get(name));
		if (wrong !== undefined) throw new Error(`${name} ${wrong}.`);
	}
}

/** Runs `plan` on a fresh batch and records each step in the spec's terms. */
async function record(many: boolean, plan: readonly Step[]): Promise<Observation[]> {
	const run = startRun(many);
	vi.setSystemTime(0);
	for (const step of plan) {
		// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
		if (step.k === "ask") await ask(run, step);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "tick") await pass(run, WAIT);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "wait") await pass(run, 25);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "host") await host(run, step);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else if (step.k === "close") await close(run);
		// oxlint-disable-next-line no-await-in-loop -- in order
		else await stop(run, step.k);
	}
	// The end of every run: the request goes away, so every read left settles and is seen.
	await stop(run, "abort");
	drained(run);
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

	it("makes only steps the spec allows, with a host asked one read per call", async () => {
		await fc.assert(
			fc.asyncProperty(steps, async (plan) => {
				// On a mismatch, the message names the step the spec does not allow.
				expect(conform(await record(false, plan))).toMatchObject({ status: "conforms" });
			}),
			{ numRuns: 60, seed: 2026 },
		);
	});

	it("makes only steps the spec allows, with a host asked every read of a send in one call", async () => {
		await fc.assert(
			fc.asyncProperty(steps, async (plan) => {
				expect(conform(await record(true, plan))).toMatchObject({ status: "conforms" });
			}),
			{ numRuns: 60, seed: 2027 },
		);
	});

	it("is not a rubber stamp: reads failed as themselves for their group's failure are reported", () => {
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
			by: { ...sent.by, r1: "self", r2: "self" },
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
