/**
 * This oracle owns the read batch's promise for one request's reads of a provider that batches:
 * reads queued in one window go to the host together, each settles once with its own outcome at
 * the moment the contract says, nothing is sent after the stream stops, and nothing is left
 * waiting when it ends. It owns `src/read-batch.ts`.
 *
 * ```ts
 * provider.answer(read, { deadline: now + 25 }) // → sent with the window's other reads at now + batchWaitMs
 * provider.answer(read, { deadline: now + 4 })  // → QUERY_TIMEOUT at now + 4, never sent
 * batch.close(); provider.answer(read, at)     // → the queue sent at once; this read straight to the host
 * batch.cancel()                               // → every queued or sent read stops; none is sent after
 * request aborted                              // → the same, closed or not
 * ```
 *
 * Why does a read asked 9 ms after the first one wait only 1 ms, and a read asked once the
 * stream has ended not wait at all? Because the window starts at the queue's first read and ends
 * for all of them, and an ended stream has no window: what it held is sent at once and what
 * comes after goes straight to the host.
 *
 * Three parts make that necessary. The window: one per connection, opened by the first queued
 * read, sending every read still inside its own deadline when it ends or when the stream closes.
 * The bound: a queued read stops at its own deadline; a sent call stops at the latest deadline of
 * the send's reads (`answerMany`, or a merged read), a lone read's attempt at its own; each stops
 * when the batch's signal aborts, and only then: a read of the batch runs on the batch's signal,
 * whatever signal its caller gave. The stop: a cancel before the end, or the request going away
 * at any time, settles every queued and sent read with its reason (an Error, whatever the request
 * was aborted with) and rejects later reads at once; a read that went straight to the host after
 * the end is its caller's to bound by deadline, and stops only when the request goes away.
 *
 * The laws come from docs/custom-data-layer.md, "Timing" ("a request's reads wait
 * query.batchWaitMs from the first one before they are sent") and "When something fails" ("a
 * read past its deadline, or a request that went away, is never asked again"), and from
 * `ReadBatch` in read-batch.ts (close, cancel). For every timeline of asks, waits, host replies,
 * an end, a cancel and an abort: every read settles once, with the host's answer, its timeout,
 * the host's failure or the stop's reason, at the moment the model predicts; the host is asked
 * exactly as the model predicts; and no timer is left once the stream has ended and the host has
 * answered. A broken first law leaves a tile spinning or failing at the wrong time; a broken
 * second asks the host after the request went away, or one read at a time; a broken third keeps
 * a finished request's memory alive. A fourth law: a provider batches exactly when it combines
 * or answers many, and the batch's provider keeps the source's records reader and `other: false`.
 *
 * The model is a pure step function over virtual time: its timers (the window, each queued
 * read's deadline, each sent call's bound) fire in time order, and replies settle every call
 * pending at that moment. The driver runs the real batch under fake timers, with a host that
 * holds every call until a reply step and ignores the signal (the worst a host can do), and
 * observes each read's outcome with the virtual time it settled at, each host call with the time
 * it was made, sorted (calls at one instant have no promised order), and the timers left. Each
 * history ends with the stream's end and two replies, so every read the batch holds must settle.
 */
import type {
	ProviderAnswer,
	ProviderRead,
	QueryProvider,
	ReadContext,
} from "@derive-to/dashboards-core";
import { differs, type Observation, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";
import { vi } from "vitest";
import { batches, readBatch } from "../src/read-batch";
import { oracleAnswer, model as taskModel, taskRead } from "./task-oracle";

type Deadline = "past" | "soon" | "brief" | "late" | "far" | "never" | "nan";
type Step =
	/** `via`: the provider asked: 0 and 1 are two providers of one connection, 2 another connection's. */
	| { k: "ask"; r: number; deadline: Deadline; own: boolean; via: number }
	/** The caller aborts the signal it gave read `r`, when it gave one of its own. */
	| { k: "caller abort"; r: number }
	| { k: "wait"; ms: number }
	| { k: "reply"; how: "answers" | "fails" }
	| { k: "close" }
	| { k: "cancel" }
	| { k: "abort" };
type History = {
	host: "many" | "one";
	/** What the request is aborted with: an Error, or a text. */
	reason: "error" | "text";
	/** The request went away before the batch was made. */
	gone: boolean;
	steps: Step[];
};
type Expected = {
	outcomes: string[];
	calls: string[];
	timers: number;
	/** The timers waiting right after each cancel or abort. */
	"timers at a stop": number[];
	/** Whether the batch's signal says it stopped. */
	stopped: boolean;
	states: string[];
};

const WAIT = 10;
const DEADLINE: Readonly<Record<Deadline, number>> = {
	past: 0,
	soon: 4,
	brief: 8,
	late: 25,
	far: 10_000,
	never: Number.POSITIVE_INFINITY,
	nan: Number.NaN,
};
/**
 * Four reads: two first measures, a row cap, and one that shares a group with the first when the
 * host combines (its measures are the union of both, so the merged read is this one).
 */
const READS: readonly ProviderRead[] = [
	taskRead(["task.count"]),
	taskRead(["task.done"]),
	taskRead(["task.count"], 1),
	taskRead(["task.count", "task.done"]),
];
const MERGES = [0, 3];
/** The providers a read may be asked through: two of the connection "main", one of "side". */
const VIA = [
	{ connection: "main", source: "A" },
	{ connection: "main", source: "B" },
	{ connection: "side", source: "C" },
] as const;
const viaOf = (via: number) => VIA[via] ?? VIA[0];
/** How a call is logged: when, through which source, what, until when, on which signal. */
const callName = (now: number, source: string, what: string, deadline: number) =>
	`${String(now)} ${source} ${what} until ${String(deadline)} on the batch's signal`;
const TEXT = "the tab closed";

// ---- The model ---------------------------------------------------------------------------

type Timer = { at: number; seq: number; fire: () => void };
type Call = {
	reads: number[];
	pending: boolean;
	/** A send's call (answerMany or a merged read): a failure asks each read alone. */
	send: boolean;
	/** Stops when the batch's signal aborts. */
	stoppable: boolean;
	bound?: Timer | undefined;
};
/** How a stop settles a queued read (or a later one), and a sent one. */
type Stop = { why: "cancelled" | "aborted"; queued: string; sent: string };

const stopOf = (why: Stop["why"], reason: History["reason"]): Stop =>
	why === "cancelled"
		? { why, queued: "cancelled", sent: "cancelled" }
		: reason === "error"
			? { why, queued: "aborted", sent: "aborted" }
			: { why, queued: `aborted: ${TEXT}`, sent: `aborted: ${TEXT}` };

/** The batch as the contract describes it, stepped through virtual time. */
function model(history: History): Expected {
	let now = 0;
	let seq = 0;
	let closed = false;
	let stopped: Stop | undefined = history.gone ? stopOf("aborted", history.reason) : undefined;
	type Queue = { members: number[]; window: Timer; source: string };
	const queues = new Map<string, Queue>();
	const vias = new Map<number, number>();
	const timers = new Set<Timer>();
	const expiries = new Map<number, Timer>();
	const deadlines = new Map<number, number>();
	const own = new Set<number>();
	const outcomes = new Map<number, string>();
	const calls: Call[] = [];
	const log: string[] = [];
	const states = new Set<string>();

	const timer = (at: number, fire: () => void): Timer | undefined => {
		if (!Number.isFinite(at)) return undefined;
		const t = { at, seq: seq++, fire };
		timers.add(t);
		return t;
	};
	const clear = (t: Timer | undefined) => {
		if (t !== undefined) timers.delete(t);
	};
	const settle = (r: number, how: string) => {
		if (!outcomes.has(r)) outcomes.set(r, `${how} at ${String(now)}`);
	};
	const end = (c: Call) => {
		c.pending = false;
		clear(c.bound);
	};
	// A host call: logged with the deadline the host is given; bound at `boundAt` (none: Infinity).
	const call = (
		source: string,
		what: string,
		c: Omit<Call, "pending" | "bound">,
		deadline: number,
		boundAt = deadline,
	) => {
		log.push(callName(now, source, what, deadline));
		const made: Call = { ...c, pending: true };
		made.bound = timer(boundAt, () => {
			end(made);
			failed(made, "timed out", true);
			states.add("a sent call times out");
		});
		calls.push(made);
	};
	// A read asked alone through its own attempt: under its own deadline and the batch's signal.
	const attempt = (r: number) => {
		const deadline = deadlines.get(r) ?? 0;
		if (now >= deadline) {
			settle(r, "timed out");
			states.add("an attempt past its own deadline");
		} else
			call(
				viaOf(vias.get(r) ?? 0).source,
				`answer ${String(r)}`,
				{
					reads: [r],
					send: false,
					stoppable: true,
				},
				deadline,
			);
	};
	function failed(c: Call, how: string, stop: boolean) {
		for (const r of c.reads) {
			// A send's call that fails, and not by a stop, asks each of its reads alone.
			if (c.send && !stop) {
				states.add("a failed call's reads asked alone");
				attempt(r);
			} else settle(r, how);
		}
	}
	// A send's reads still inside their deadlines; the others time out here.
	const liveOf = (members: readonly number[]) => {
		const live: number[] = [];
		for (const r of members) {
			clear(expiries.get(r));
			// A deadline that is not a number is none: it never passes.
			if (now >= (deadlines.get(r) ?? 0)) {
				settle(r, "timed out");
				states.add("a read expires at its send");
			} else live.push(r);
		}
		if (live.length === 0 && members.length > 0) states.add("a send with nothing left to send");
		if (live.length > 1) states.add("reads sent together");
		return live;
	};
	// A connection's queue, sent through the provider of its first read still waiting.
	const send = (name: string) => {
		const queue = queues.get(name);
		if (queue === undefined) return;
		const { members, window } = queue;
		queues.delete(name);
		clear(window);
		const live = liveOf(members);
		if (live.length === 0) return;
		const latest = Math.max(...live.map((r) => deadlines.get(r) ?? 0));
		const { source } = viaOf(vias.get(live[0] ?? 0) ?? 0);
		if (history.host === "many") {
			call(
				source,
				`many ${live.toSorted((a, b) => a - b).join(",")}`,
				{ reads: live, send: true, stoppable: true },
				latest,
			);
			return;
		}
		// A host that combines: the first and the fourth read go as one, the fourth's read.
		const merged = MERGES.every((r) => live.includes(r)) ? MERGES : [];
		if (merged.length > 0) {
			states.add("reads merged for a host that combines");
			call(
				source,
				`answer ${String(MERGES[1])}`,
				{ reads: live.filter((r) => merged.includes(r)), send: true, stoppable: true },
				latest,
			);
		}
		for (const r of live) if (!merged.includes(r)) attempt(r);
	};
	const stop = (why: Stop["why"]) => {
		if (stopped !== undefined) return;
		const s = stopOf(why, history.reason);
		stopped = s;
		if (queues.size > 0) states.add(`${why} while queued`);
		for (const queue of queues.values()) {
			for (const r of queue.members) {
				settle(r, s.queued);
				clear(expiries.get(r));
			}
			clear(queue.window);
		}
		queues.clear();
		for (const c of calls.filter((x) => x.pending && x.stoppable)) {
			states.add(`${why} while sent`);
			end(c);
			failed(c, s.sent, true);
		}
	};
	const ask = (r: number, d: Deadline, ownSignal: boolean, via: number) => {
		const deadline = now + DEADLINE[d];
		deadlines.set(r, deadline);
		vias.set(r, via);
		const { connection, source } = viaOf(via);
		if (ownSignal) own.add(r);
		if (Number.isNaN(deadline)) states.add("a read whose deadline is not a number");
		if (stopped !== undefined) {
			states.add("asked after a stop");
			settle(r, stopped.queued);
		} else if (closed) {
			states.add("a read straight to the host");
			call(
				source,
				`answer ${String(r)}`,
				{ reads: [r], send: false, stoppable: false },
				deadline,
				Number.POSITIVE_INFINITY,
			);
		} else {
			let q = queues.get(connection);
			if (q === undefined) {
				const window = timer(now + WAIT, () => {
					send(connection);
				});
				if (window === undefined) throw new Error("A window is a finite wait.");
				q = { members: [], window, source };
				queues.set(connection, q);
			} else {
				states.add("a read joins an open window");
				if (q.source !== source) states.add("a second provider of one connection");
			}
			if (connection !== "main") states.add("a read of another connection");
			q.members.push(r);
			const queue = q;
			const expiry = timer(deadline, () => {
				settle(r, "timed out");
				states.add("a queued read expires");
				queue.members = queue.members.filter((x) => x !== r);
				if (queue.members.length === 0 && queues.get(connection) === queue) {
					clear(queue.window);
					queues.delete(connection);
					states.add("an emptied window closes");
				}
			});
			if (expiry === undefined) states.add("a read with no deadline");
			else expiries.set(r, expiry);
		}
	};
	const advance = (ms: number) => {
		const target = now + ms;
		for (;;) {
			const next = [...timers]
				.filter((t) => t.at <= target)
				.toSorted((a, b) => a.at - b.at || a.seq - b.seq)[0];
			if (next === undefined) break;
			timers.delete(next);
			now = next.at;
			next.fire();
		}
		now = target;
	};
	const reply = (how: "answers" | "fails") => {
		for (const c of calls.filter((x) => x.pending)) {
			end(c);
			if (how === "answers") for (const r of c.reads) settle(r, "answered");
			else failed(c, "host failed", false);
		}
	};
	const close = () => {
		closed = true;
		if (queues.size > 0) states.add("the end sends at once");
		for (const name of queues.keys()) send(name);
	};

	const cancel = () => {
		if (closed && stopped === undefined) states.add("a cancel after the end does nothing");
		if (!closed) stop("cancelled");
	};
	const act = (step: Step) => {
		if (step.k === "ask") ask(step.r, step.deadline, step.own, step.via);
		else if (step.k === "wait") advance(step.ms);
		else if (step.k === "reply") reply(step.how);
		else if (step.k === "close") close();
		else if (step.k === "cancel") cancel();
		// The batch's reads stop on its own signal, whatever signal a caller gave: nothing happens.
		else if (step.k === "caller abort") {
			if (own.has(step.r)) states.add("a caller's own signal aborted");
		} else stop("aborted");
	};

	if (history.gone) states.add("a request gone before the batch");
	const atStops: number[] = [];
	for (const step of history.steps) {
		act(step);
		if (step.k === "cancel" || step.k === "abort") atStops.push(timers.size);
	}
	// The stream ends; the host answers what it holds, and what that asks.
	close();
	reply("answers");
	reply("answers");
	return {
		outcomes: READS.map((_, r) =>
			deadlines.has(r) ? (outcomes.get(r) ?? "never settled") : "not asked",
		),
		calls: log.toSorted(),
		timers: timers.size,
		"timers at a stop": atStops,
		stopped: stopped !== undefined,
		states: [...states],
	};
}

// ---- The driver --------------------------------------------------------------------------

type Observe = (checkpoint: string, value: unknown) => void;
type Held = { settle: (ok: boolean) => void };

const flush = async () => {
	for (let i = 0; i < 40; i++)
		// oxlint-disable-next-line no-await-in-loop -- lets every settled promise run on
		await Promise.resolve();
};

/** A value's text with its keys sorted: two reads with the same content give the same text. */
function stable(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map((v) => stable(v)).join(",")}]`;
	if (typeof value === "object" && value !== null)
		return `{${Object.entries(value)
			.filter(([, v]) => v !== undefined)
			.toSorted(([a], [b]) => (a < b ? -1 : 1))
			.map(([k, v]) => `${k}:${stable(v)}`)
			.join(",")}}`;
	return JSON.stringify(value) ?? "undefined";
}
const CONTENTS = READS.map((read) => stable(read));

/** The library's own reasons a read stops, by message. */
const REASONS: Readonly<Record<string, (error: Error) => string>> = {
	"The stream was cancelled.": () => "cancelled",
	"The request was aborted.": (error) =>
		error.cause === undefined
			? "aborted: no reason"
			: `aborted: ${typeof error.cause === "string" ? error.cause : JSON.stringify(error.cause)}`,
};

/** How a read stopped, by the library's reason: its timeout, a stop's reason, or anything else. */
function labelOf(error: unknown): string {
	if (!(error instanceof Error)) return `not an Error: ${String(error)}`;
	if ("code" in error && error.code === "QUERY_TIMEOUT") return "timed out";
	return REASONS[error.message]?.(error) ?? `library error: ${error.message}`;
}

/** Runs one history; a production error is an observation, which the laws reject. */
async function drive(history: History, observe: Observe) {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
	vi.setSystemTime(0);
	try {
		await run(history, observe);
	} catch (error) {
		observe("driver error", error instanceof Error ? error.message : String(error));
	} finally {
		vi.useRealTimers();
	}
}

async function run(history: History, observe: Observe) {
	const request = new AbortController();
	const gone = new Error("The request went away.");
	const reason = history.reason === "error" ? gone : TEXT;
	const hostFailure = new Error("The host failed.");
	if (history.gone) request.abort(reason);
	const batch = readBatch(new Request("http://app.test/", { signal: request.signal }), WAIT);
	const held: Held[] = [];
	const log: string[] = [];
	const nameOf = (read: ProviderRead) => String(CONTENTS.indexOf(stable(read)));
	// A host that holds every call until a reply and ignores the signal; it logs what it is given.
	const hold = <T>(source: string, what: string, at: ReadContext, value: () => T) => {
		const signal = at.signal === batch.signal ? "the batch's signal" : "another signal";
		log.push(
			`${String(Date.now())} ${source} ${what} until ${String(at.deadline - 0)} on ${signal}`,
		);
		return new Promise<T>((resolve, reject) => {
			held.push({
				settle: (ok) => {
					if (ok) resolve(value());
					else reject(hostFailure);
				},
			});
		});
	};
	const sourceOf = (label: string): QueryProvider => ({
		kind: "provider",
		...(history.host === "one" ? { combines: true } : {}),
		answer: (read, at) => hold(label, `answer ${nameOf(read)}`, at, () => oracleAnswer(read)),
		...(history.host === "many"
			? {
					answerMany: (reads: readonly ProviderRead[], at: ReadContext) =>
						hold(
							label,
							`many ${reads
								.map((read) => nameOf(read))
								.toSorted()
								.join(",")}`,
							at,
							() => reads.map((read) => oracleAnswer(read)),
						),
				}
			: {}),
	});
	// Two providers of one connection (a connection given as a function) and one of another.
	const providers = VIA.map((v) => batch.provider(v.connection, sourceOf(v.source), taskModel));
	const outcomes = new Map<number, string>();
	const label = (error: unknown) => {
		if (error === gone) return "aborted";
		if (error === hostFailure) return "host failed";
		return labelOf(error);
	};
	const settled = (r: number, how: string) => {
		const at = `${how} at ${String(Date.now())}`;
		// A second settle of one read is a violation the check must see.
		outcomes.set(r, outcomes.has(r) ? `settled twice: ${outcomes.get(r) ?? ""}, ${at}` : at);
	};
	const asked = new Set<number>();
	// The signals callers gave of their own, by read.
	const callers = new Map<number, AbortController>();
	const reply = async (ok: boolean) => {
		for (const h of held.splice(0)) h.settle(ok);
		await flush();
	};
	const ask = (step: Extract<Step, { k: "ask" }>) => {
		const read = READS[step.r];
		if (read === undefined) return;
		asked.add(step.r);
		const caller = new AbortController();
		if (step.own) callers.set(step.r, caller);
		const signal = step.own ? caller.signal : batch.signal;
		const at: ReadContext = { signal, deadline: Date.now() + DEADLINE[step.deadline] };
		(providers[step.via] ?? providers[0])?.answer(read, at).then(
			(answer: ProviderAnswer) => {
				// Its own answer, not another read's.
				settled(
					step.r,
					stable(answer) === stable(oracleAnswer(read)) ? "answered" : "another read's answer",
				);
				return null;
			},
			(error: unknown) => {
				settled(step.r, label(error));
				return null;
			},
		);
	};
	const act = async (step: Step) => {
		if (step.k === "ask") ask(step);
		else if (step.k === "wait") await vi.advanceTimersByTimeAsync(step.ms);
		else if (step.k === "reply") await reply(step.how === "answers");
		else if (step.k === "close") batch.close();
		else if (step.k === "cancel") batch.cancel();
		else if (step.k === "caller abort")
			callers.get(step.r)?.abort(new Error("The caller went away."));
		else request.abort(reason);
		await flush();
	};
	const atStops: number[] = [];
	for (const step of history.steps) {
		// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
		await act(step);
		if (step.k === "cancel" || step.k === "abort") atStops.push(vi.getTimerCount());
	}
	batch.close();
	await flush();
	await reply(true);
	await reply(true);
	observe(
		"outcomes",
		READS.map((_, r) => (asked.has(r) ? (outcomes.get(r) ?? "never settled") : "not asked")),
	);
	observe("calls", log.toSorted());
	observe("timers", vi.getTimerCount());
	observe("timers at a stop", atStops);
	observe("stopped", batch.signal.aborted);
}

// ---- The histories -----------------------------------------------------------------------

const step: fc.Arbitrary<Step> = fc.oneof(
	{
		arbitrary: fc.record({
			k: fc.constant("ask" as const),
			r: fc.integer({ min: 0, max: READS.length - 1 }),
			deadline: fc.constantFrom<Deadline>("past", "soon", "brief", "late", "far", "never", "nan"),
			own: fc.boolean(),
			// Mostly the first provider, so reads meet in one queue.
			via: fc.oneof(
				{ arbitrary: fc.constant(0), weight: 4 },
				{ arbitrary: fc.constantFrom(1, 2), weight: 1 },
			),
		}),
		weight: 4,
	},
	{
		arbitrary: fc.record({ k: fc.constant("wait" as const), ms: fc.constantFrom(1, 3, 7, 12, 30) }),
		weight: 4,
	},
	{
		arbitrary: fc.record({
			k: fc.constant("reply" as const),
			how: fc.constantFrom("answers" as const, "fails" as const),
		}),
		weight: 2,
	},
	{ arbitrary: fc.record({ k: fc.constant("close" as const) }), weight: 1 },
	{
		arbitrary: fc.record({
			k: fc.constant("caller abort" as const),
			r: fc.integer({ min: 0, max: READS.length - 1 }),
		}),
		weight: 1,
	},
	{ arbitrary: fc.record({ k: fc.constant("cancel" as const) }), weight: 1 },
	{ arbitrary: fc.record({ k: fc.constant("abort" as const) }), weight: 1 },
);
const histories = fc.record({
	host: fc.constantFrom("many" as const, "one" as const),
	reason: fc.constantFrom("error" as const, "text" as const),
	gone: fc.oneof(
		{ arbitrary: fc.constant(false), weight: 5 },
		{ arbitrary: fc.constant(true), weight: 1 },
	),
	steps: fc.array(step, { maxLength: 20 }),
});

/** A plan: each read asked at most once, at its first ask. */
const resolve = (history: History): History => {
	const seen = new Set<number>();
	return {
		...history,
		steps: history.steps.filter((s) => {
			if (s.k !== "ask") return true;
			if (seen.has(s.r)) return false;
			seen.add(s.r);
			return true;
		}),
	};
};

const ask = (r: number, deadline: Deadline = "far", own = false, via = 0): Step => ({
	k: "ask",
	r,
	deadline,
	own,
	via,
});
const wait = (ms: number): Step => ({ k: "wait", ms });
/**
 * A history that enters a state: the generated one's host (unless the state needs one) and abort
 * reason, a batch made before the request goes away, the state's steps, then up to ten of the
 * generated steps, so each state is followed by varied continuations.
 */
const from =
	(h: History) =>
	(host: History["host"] | undefined, steps: Step[], more: Partial<History> = {}): History => ({
		...h,
		host: host ?? h.host,
		gone: false,
		steps: [...steps, ...h.steps.slice(0, 10)],
		...more,
	});

const STATES = [
	"reads sent together",
	"a read joins an open window",
	"a queued read expires",
	"an emptied window closes",
	"a read expires at its send",
	"a send with nothing left to send",
	"a sent call times out",
	"cancelled while queued",
	"cancelled while sent",
	"aborted while queued",
	"aborted while sent",
	"a cancel after the end does nothing",
	"asked after a stop",
	"a request gone before the batch",
	"the end sends at once",
	"a read straight to the host",
	"a failed call's reads asked alone",
	"an attempt past its own deadline",
	"reads merged for a host that combines",
	"a read with no deadline",
	"a caller's own signal aborted",
	"a read whose deadline is not a number",
	"a read of another connection",
	"a second provider of one connection",
];

const constructed = [
	{
		name: "a window sends its reads together",
		enters: ["reads sent together", "a read joins an open window"],
		build: (h: History): History => from(h)(undefined, [ask(0), wait(3), ask(1), wait(7)]),
	},
	{
		name: "a queued read expires and its window closes",
		enters: ["a queued read expires", "an emptied window closes"],
		build: (h: History): History => from(h)(undefined, [ask(0, "soon"), wait(7), ask(1), wait(12)]),
	},
	{
		name: "a read expires while another waits",
		enters: ["a queued read expires", "reads sent together"],
		build: (h: History): History => from(h)(undefined, [ask(0, "soon"), ask(1), ask(2), wait(12)]),
	},
	{
		name: "a window emptied by a deadline, then a read and the end",
		enters: ["an emptied window closes", "the end sends at once"],
		build: (h: History): History =>
			from(h)(undefined, [ask(0, "soon"), wait(7), ask(1), wait(3), wait(1), { k: "close" }]),
	},
	{
		name: "a read expires at its send",
		enters: ["a read expires at its send"],
		build: (h: History): History =>
			from(h)(undefined, [ask(0), wait(3), wait(3), ask(1, "soon"), wait(7)]),
	},
	{
		name: "a send whose reads have all expired",
		enters: ["a send with nothing left to send"],
		build: (h: History): History =>
			from(h)(undefined, [ask(0, "brief"), wait(3), wait(3), ask(1, "soon"), wait(7)]),
	},
	{
		name: "a sent call runs past its latest deadline",
		enters: ["a sent call times out"],
		build: (h: History): History =>
			from(h)(undefined, [ask(0, "late"), ask(1, "late"), wait(12), wait(30)]),
	},
	{
		name: "a cancel while reads are queued",
		enters: ["cancelled while queued", "asked after a stop"],
		build: (h: History): History => from(h)(undefined, [ask(0), wait(3), { k: "cancel" }, ask(1)]),
	},
	{
		name: "a cancel while calls are out",
		enters: ["cancelled while sent", "a caller's own signal aborted"],
		build: (h: History): History =>
			from(h)(undefined, [
				ask(2, "far", true),
				ask(1),
				ask(0),
				ask(3),
				wait(12),
				{ k: "caller abort", r: 2 },
				{ k: "cancel" },
			]),
	},
	{
		name: "the request goes away while reads are queued and sent",
		enters: ["aborted while sent", "aborted while queued"],
		build: (h: History): History =>
			from(h)(undefined, [ask(0), wait(12), ask(1), { k: "abort" }], { reason: "text" }),
	},
	{
		name: "the request is gone before the batch",
		enters: ["a request gone before the batch", "asked after a stop"],
		build: (h: History): History =>
			from(h)(undefined, [ask(2), ask(0)], { gone: true, reason: "text" }),
	},
	{
		name: "the end sends at once and later reads go straight to the host",
		enters: [
			"the end sends at once",
			"a read straight to the host",
			"a cancel after the end does nothing",
		],
		build: (h: History): History =>
			from(h)(undefined, [ask(0), wait(3), { k: "close" }, ask(1), { k: "cancel" }, wait(1)]),
	},
	{
		name: "a failed call's reads asked alone",
		enters: ["a failed call's reads asked alone", "reads sent together"],
		build: (h: History): History =>
			from(h)("many", [ask(0), ask(1), wait(12), { k: "reply", how: "fails" }, wait(1)]),
	},
	{
		name: "a rerun past its read's own deadline",
		enters: ["a failed call's reads asked alone", "an attempt past its own deadline"],
		build: (h: History): History =>
			from(h)("many", [
				ask(0, "late"),
				ask(1, "never"),
				wait(12),
				wait(30),
				{ k: "reply", how: "fails" },
			]),
	},
	{
		name: "a host that combines merges two reads, and the merged read fails",
		enters: ["reads merged for a host that combines", "a failed call's reads asked alone"],
		build: (h: History): History =>
			from(h)("one", [ask(0), ask(3, "late"), ask(1), wait(12), { k: "reply", how: "fails" }]),
	},
	{
		name: "reads past their deadline and with a deadline that is not a number",
		enters: ["a read whose deadline is not a number", "a queued read expires"],
		build: (h: History): History =>
			from(h)(undefined, [ask(0, "past"), ask(1, "nan"), wait(1), wait(12)]),
	},
	{
		name: "reads with no deadline",
		enters: ["a read with no deadline", "reads sent together"],
		build: (h: History): History =>
			from(h)(undefined, [ask(0, "never"), ask(1, "never", true), wait(12), wait(30)]),
	},
	{
		name: "two providers of one connection, and another connection",
		enters: [
			"a second provider of one connection",
			"a read of another connection",
			"reads sent together",
		],
		build: (h: History): History =>
			from(h)(undefined, [
				ask(0, "far", false, 1),
				ask(1, "late", false, 0),
				ask(2, "far", false, 2),
				wait(12),
			]),
	},
];

function compare(
	law: string,
	checkpoints: readonly string[],
	trace: readonly Observation[],
	expected: Expected,
) {
	const actual = new Map(trace.map(({ checkpoint, value }) => [checkpoint, value]));
	const owed: Record<string, unknown> = {
		outcomes: expected.outcomes,
		calls: expected.calls,
		timers: expected.timers,
		"timers at a stop": expected["timers at a stop"],
		stopped: expected.stopped,
	};
	for (const checkpoint of checkpoints) {
		const difference = differs(checkpoint, law, actual.get(checkpoint), owed[checkpoint]);
		if (difference !== undefined) return difference;
	}
	return differs("driver error", law, actual.get("driver error") ?? null, null) ?? pass;
}

function corrupt(checkpoint: string, change: (value: unknown) => unknown) {
	return (trace: readonly Observation[]) =>
		trace.map((entry) =>
			entry.checkpoint === checkpoint ? { ...entry, value: change(entry.value) } : entry,
		);
}

/** What the timeline laws leave out. */
const LIMITS =
	"Two connections, one with two equivalent providers; four reads, each asked at most once (a second ask of one read is left out of the grammar), two of which share a group when the host combines (grouping is the dispatch oracle's); a host that ignores the signal; deadlines past, of 4, 8, 25 and 10000 ms, none, or not a number; a caller's own signal only as one the batch ignores.";

const seed = 20261209;
const settlesOnce = "each read settles once, as its own, on time";
const sentAsPromised = "the host is asked as the window, the end and the stop say";
const nothingLeft = "an ended request leaves no timer";

const shared = {
	histories: {
		arbitrary: histories,
		fixedSeeds: [seed],
		runs: 60,
		bases: 3,
		states: STATES,
		constructed,
	},
	resolve,
	model,
	reached: (_plan: History, _trace: readonly Observation[], expected: Expected) => expected.states,
	driver: drive,
	timeout: 60_000,
};

oracleProperty<History, Expected>({
	id: "read-batch-outcomes",
	owns: ["src/read-batch.ts"],
	law: {
		statement:
			"For every timeline of asks, waits, host replies, an end, a cancel and an abort, every read settles once, with the host's answer, its timeout, the host's failure or the stop's reason (always an Error), at the moment the contract says.",
		authority:
			"docs/custom-data-layer.md, Timing and When something fails; ReadBatch in src/read-batch.ts (close, cancel)",
		limits: LIMITS,
	},
	...shared,
	check: (_plan, trace, expected) => compare(settlesOnce, ["outcomes"], trace, expected),
	calibrations: [
		{
			name: "a queued read that never settles",
			law: settlesOnce,
			history: { constructed: "a queued read expires and its window closes" },
			corrupt: corrupt("outcomes", (value) =>
				Array.isArray(value)
					? value.map((o: unknown) => (o === "not asked" ? "not asked" : "never settled"))
					: value,
			),
		},
	],
});

oracleProperty<History, Expected>({
	id: "read-batch-calls",
	owns: ["src/read-batch.ts"],
	law: {
		statement:
			"For every timeline, the host is asked once per window with every read still inside its deadline, at the window's end or the stream's end, each read of a failed send once alone, every read after the end straight away, and nothing after a stop; and the batch's signal says whether it stopped.",
		authority:
			"docs/custom-data-layer.md, Timing (reads wait batchWaitMs from the first one) and When something fails",
		limits: `${LIMITS} Calls at one instant have no promised order, so they are compared as a sorted list.`,
	},
	...shared,
	check: (_plan, trace, expected) => compare(sentAsPromised, ["calls", "stopped"], trace, expected),
	calibrations: [
		{
			name: "reads sent one at a time",
			law: sentAsPromised,
			history: { constructed: "a window sends its reads together" },
			corrupt: corrupt("calls", () => ["10 many 0", "10 many 1"]),
		},
	],
});

oracleProperty<History, Expected>({
	id: "read-batch-timers",
	owns: ["src/read-batch.ts"],
	law: {
		statement:
			"For every timeline, a stop leaves no window or queued read's deadline waiting, and once the stream has ended and the host has answered what it holds, the batch has no timer left: no window, no queued read's deadline, no call's bound.",
		authority: "ReadBatch in src/read-batch.ts: a request-owned batch, released with its request",
		limits: `${LIMITS} Counts the fake clock's pending timers, which the host stand-in never makes.`,
	},
	...shared,
	check: (_plan, trace, expected) =>
		compare(nothingLeft, ["timers at a stop", "timers"], trace, expected),
	calibrations: [
		{
			name: "a window left behind",
			law: nothingLeft,
			history: { constructed: "a queued read expires and its window closes" },
			corrupt: corrupt("timers", () => 1),
		},
	],
});

// ---- The provider the batch wraps ---------------------------------------------------------

type Shape = { combines: boolean; many: boolean; others: boolean };
const SHAPES: readonly Shape[] = [false, true].flatMap((combines) =>
	[false, true].flatMap((many) => [false, true].map((others) => ({ combines, many, others }))),
);
const keeps = "a batching provider, and the batch's wrap of it";

oracleProperty<Shape, Record<string, unknown>>({
	id: "read-batch-provider",
	owns: ["src/read-batch.ts#batches", "src/read-batch.ts#readBatch"],
	law: {
		statement:
			"For every provider shape, the provider batches exactly when it combines or answers many, and the batch's provider is a provider with the source's own records reader and its `other: false` (it cannot answer Other).",
		authority:
			"docs/custom-data-layer.md: a provider that sets neither works as before; read-batch.ts, provider",
		limits: "The wrap's answer is the other laws'.",
	},
	histories: SHAPES,
	label: (s) =>
		`combines ${String(s.combines)}, many ${String(s.many)}, records and no Other ${String(s.others)}`,
	model: (s) => ({
		batches: s.combines || s.many,
		kind: "provider",
		records: s.others ? "the source's" : "none",
		other: s.others ? false : "not said",
	}),
	driver(s, observe) {
		const records = () => Promise.reject(new Error("Records are not read here."));
		const source: QueryProvider = {
			kind: "provider",
			answer: () => Promise.resolve({ rows: [] }),
			...(s.combines ? { combines: true } : {}),
			...(s.many ? { answerMany: () => Promise.resolve([]) } : {}),
			// A host that cannot add up the groups a limit leaves out says `other: false`.
			...(s.others ? { records, other: false } : {}),
		};
		const wrapped = readBatch(new Request("http://app.test/"), WAIT).provider(
			"main",
			source,
			taskModel,
		);
		observe("batches", batches(source));
		observe("kind", wrapped.kind);
		observe(
			"records",
			wrapped.records === undefined
				? "none"
				: wrapped.records === records
					? "the source's"
					: "another",
		);
		observe("other", wrapped.other ?? "not said");
	},
	check: (_s, trace, expected) => {
		const actual = new Map(trace.map(({ checkpoint, value }) => [checkpoint, value]));
		for (const [checkpoint, value] of Object.entries(expected)) {
			const difference = differs(checkpoint, keeps, actual.get(checkpoint), value);
			if (difference !== undefined) return difference;
		}
		return pass;
	},
	calibrations: [
		{
			name: "a provider that sets neither, batched",
			law: keeps,
			history: { enumerated: 0 },
			corrupt: corrupt("batches", () => true),
		},
	],
});
