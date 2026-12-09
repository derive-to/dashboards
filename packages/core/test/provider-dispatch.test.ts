import { describe, expect, it } from "vitest";
import { oracleProvider } from "../laws/oracle-provider";
import { kitCases } from "../src/conformance/cases";
import { inputOf } from "../src/conformance/check";
import { DATASET } from "../src/conformance/dataset";
import {
	type DispatchCalls,
	type DispatchEntry,
	type Dispatched,
	dispatch,
	type EngineInput,
	type ProviderAnswer,
	type ProviderRead,
	provideQuery,
} from "../src/engine/index";
import { memberAnswer } from "../src/engine/provider/combine";
import { EngineError } from "../src/error/refusal";

// How one send fails, read by read: a group of more than one that fails in any way has each of
// its reads asked once alone (never one read failing for another's measure); a read alone fails
// as itself; a stop is never asked again; each read settles on its own.

const live = () => ({ signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY });

/**
 * Jobs by status: three reads that differ only in their measures, all led by the count (with no
 * order, the first measure ranks, so it is part of what reads must share).
 */
async function world() {
	const c = kitCases().find(
		(k) =>
			k.query.source === "job" &&
			(k.query.dimensions?.length ?? 0) === 1 &&
			k.query.dimensions?.[0]?.limit === undefined &&
			k.query.time === undefined &&
			k.query.calc === undefined,
	);
	if (c === undefined) throw new Error("The kit has no plain grouped job query.");
	const input: EngineInput = inputOf(c, DATASET.now);
	const oracle = oracleProvider(input);
	const asked: ProviderRead[] = [];
	await provideQuery(
		input,
		{
			kind: "provider",
			answer: (r, at) => {
				asked.push(r);
				return oracle.answer(r, at);
			},
		},
		live(),
	);
	const [read] = asked;
	if (read === undefined) throw new Error("No read was asked.");
	const as = (measures: string[]): ProviderRead => ({
		...read,
		query: {
			...read.query,
			measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
		},
	});
	const reads = [
		as(["job.count"]),
		as(["job.count", "job.spend"]),
		as(["job.count", "job.durationP50"]),
	];
	return { input, oracle, reads };
}

type World = Awaited<ReturnType<typeof world>>;

/** Entries whose lone attempts are counted, through `alone` (the oracle by default). */
function entriesOf(w: World, alone?: (read: ProviderRead, i: number) => Promise<ProviderAnswer>) {
	const attempts = w.reads.map(() => 0);
	const entries: DispatchEntry[] = w.reads.map((read, i) => ({
		read,
		model: w.input.model,
		attempt: () => {
			attempts[i] = (attempts[i] ?? 0) + 1;
			return alone === undefined ? w.oracle.answer(read, live()) : alone(read, i);
		},
	}));
	return { entries, attempts };
}

/** Each entry's result, in the entries' order. */
const results = (sent: readonly Dispatched[]) => sent.map((s) => s.result);
const settle = (sent: readonly Dispatched[]) => Promise.allSettled(results(sent));

/** A value a test needs, or the test fails here. */
function must<T>(value: T | undefined, what: string): T {
	if (value === undefined) throw new Error(`No ${what}.`);
	return value;
}

/** A call that never settles: a host that hangs. */
const hang = () =>
	new Promise<never>(() => {
		// Never settles.
	});

/** The levels a read asked for, of its answer alone; the oracle answers an empty Other besides. */
const wanted = (read: ProviderRead, alone: ProviderAnswer) => ({
	rows: alone.rows,
	...(read.wants.totals ? { totals: alone.totals } : {}),
	...(read.wants.other ? { other: alone.other } : {}),
});

/** Lone attempts: the first throws before it starts, the second hangs, the rest answer. */
const throwsThenHangs = (w: World) => (read: ProviderRead, i: number) => {
	if (i === 0) throw new Error("expired before it started");
	if (i === 1) return hang();
	return w.oracle.answer(read, live());
};

/** An answerMany whose slot `bad` is an Error, the others the oracle's answers. */
const failingSlot =
	(w: World, bad: number) =>
	(reads: readonly ProviderRead[]): Promise<(ProviderAnswer | Error)[]> =>
		Promise.all(
			reads.map((r, i) =>
				i === bad ? Promise.resolve(new Error(`slot ${bad} failed`)) : w.oracle.answer(r, live()),
			),
		);

describe("one send of a provider that combines", () => {
	it("asks the three reads as one, and gives each its answer alone", async () => {
		const w = await world();
		const sent: ProviderRead[] = [];
		const { entries, attempts } = entriesOf(w);
		const calls: DispatchCalls = {
			combines: true,
			one: (read) => {
				sent.push(read);
				return w.oracle.answer(read, live());
			},
		};
		const got = await Promise.all(results(dispatch(entries, calls, { ...live(), fallback: true })));
		expect(sent).toHaveLength(1);
		expect(sent[0]?.query.measures.map((m) => m.measure)).toEqual([
			"job.count",
			"job.spend",
			"job.durationP50",
		]);
		expect(attempts).toEqual([0, 0, 0]);
		for (const [i, read] of w.reads.entries()) {
			// oxlint-disable-next-line no-await-in-loop -- one read at a time
			const alone = await w.oracle.answer(read, live());
			expect(got[i]).toEqual(wanted(read, alone));
		}
	});

	it("asks each read alone once when the combined read fails, and they answer", async () => {
		const w = await world();
		const { entries, attempts } = entriesOf(w);
		const calls: DispatchCalls = {
			combines: true,
			one: () => Promise.reject(new Error("One measure of the merged read failed.")),
		};
		const got = await settle(dispatch(entries, calls, { ...live(), fallback: true }));
		expect(got.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
		expect(attempts).toEqual([1, 1, 1]);
	});

	it("asks each read alone when a cell of the combined answer does not read for one of them", async () => {
		const w = await world();
		const { entries, attempts } = entriesOf(w);
		const calls: DispatchCalls = {
			combines: true,
			one: async (read) => {
				const answer = await w.oracle.answer(read, live());
				// The spend column holds text no sum reads; the count column is right.
				return { ...answer, rows: answer.rows.map((row) => [...row.slice(0, -1), "not a sum"]) };
			},
		};
		const got = await settle(dispatch(entries, calls, { ...live(), fallback: true }));
		expect(got.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
		expect(attempts).toEqual([1, 1, 1]);
	});

	it("never asks again after a stop: a timeout or the request gone", async () => {
		const w = await world();
		const timedOut = entriesOf(w);
		const timeout = Object.assign(new Error("past its deadline"), { code: "QUERY_TIMEOUT" });
		const calls: DispatchCalls = { combines: true, one: () => Promise.reject(timeout) };
		const got = await settle(dispatch(timedOut.entries, calls, { ...live(), fallback: true }));
		expect(got).toEqual(got.map(() => ({ status: "rejected", reason: timeout })));
		expect(timedOut.attempts).toEqual([0, 0, 0]);

		const gone = entriesOf(w);
		const stop = new AbortController();
		stop.abort(new Error("gone"));
		const failing: DispatchCalls = { combines: true, one: () => Promise.reject(new Error("x")) };
		await settle(dispatch(gone.entries, failing, { signal: stop.signal, fallback: true }));
		expect(gone.attempts).toEqual([0, 0, 0]);
	});

	it("rejects without asking again when fallback is off", async () => {
		const w = await world();
		const { entries, attempts } = entriesOf(w);
		const calls: DispatchCalls = { combines: true, one: () => Promise.reject(new Error("no")) };
		const got = await settle(dispatch(entries, calls, { ...live(), fallback: false }));
		expect(got.every((r) => r.status === "rejected")).toBe(true);
		expect(attempts).toEqual([0, 0, 0]);
	});

	it("settles each read on its own: a lone attempt that throws or hangs holds up no other", async () => {
		const w = await world();
		const { entries } = entriesOf(w, throwsThenHangs(w));
		const calls: DispatchCalls = { combines: true, one: () => Promise.reject(new Error("no")) };
		const [first, , third] = results(dispatch(entries, calls, { ...live(), fallback: true }));
		await expect(first).rejects.toThrow("expired before it started");
		const read = w.reads[2] as ProviderRead;
		await expect(third).resolves.toEqual(wanted(read, await w.oracle.answer(read, live())));
	});
});

describe("a merged read's own failures", () => {
	it("asks each read alone when the merged answer has a row of the wrong width", async () => {
		const w = await world();
		const { entries, attempts } = entriesOf(w);
		const calls: DispatchCalls = {
			combines: true,
			one: async (read) => {
				const answer = await w.oracle.answer(read, live());
				return { ...answer, rows: answer.rows.map((row) => row.slice(0, -1)) };
			},
		};
		const got = await settle(dispatch(entries, calls, { ...live(), fallback: true }));
		expect(got.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
		expect(attempts).toEqual([1, 1, 1]);
	});

	it("asks each read alone when the host refuses the merged read, and none when nothing was sent", async () => {
		const w = await world();
		const { entries, attempts } = entriesOf(w);
		const refuse: DispatchCalls = {
			combines: true,
			one: () => Promise.reject(new EngineError("PROVIDER_UNSUPPORTED", "Too many measures.")),
		};
		const got = await settle(dispatch(entries, refuse, { ...live(), fallback: true }));
		expect(got.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
		expect(attempts).toEqual([1, 1, 1]);
		expect(dispatch([], refuse, { ...live(), fallback: true })).toEqual([]);
	});

	it("keeps each member's cells as the host gave them, a big whole number too", async () => {
		const w = await world();
		const [, merged] = w.reads;
		const read = must(merged, "read");
		const big = 9_007_199_254_740_993n;
		const answer: ProviderAnswer = { rows: [["done", 2, big]] };
		expect(memberAnswer(answer, read, { columns: [1] }).rows).toEqual([["done", big]]);
	});
});

describe("one send through answerMany", () => {
	it("asks a failed combined slot's reads alone and keeps the other slots", async () => {
		const w = await world();
		// Two groups: the three reads merged, and one read with another range (never merged).
		const apart = { ...must(w.reads[0], "read"), maxRows: 7 };
		const all = { ...w, reads: [...w.reads, apart] };
		const { entries, attempts } = entriesOf(all);
		const calls: DispatchCalls = {
			combines: true,
			one: () => Promise.reject(new Error("unused")),
			many: failingSlot(w, 0),
		};
		const got = await settle(dispatch(entries, calls, { ...live(), fallback: true }));
		expect(got.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "fulfilled"]);
		expect(attempts).toEqual([1, 1, 1, 0]);
	});

	it("fails a lone read's own Error slot alone, and asks every read alone when the call fails whole", async () => {
		const w = await world();
		const plain = { ...w, reads: w.reads.map((r, i) => ({ ...r, maxRows: 100 + i })) };
		const own = entriesOf(plain);
		const slotFails: DispatchCalls = {
			combines: true,
			one: () => Promise.reject(new Error("unused")),
			many: failingSlot(w, 1),
		};
		const got = await settle(dispatch(own.entries, slotFails, { ...live(), fallback: true }));
		expect(got.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
		expect(own.attempts).toEqual([0, 0, 0]);

		for (const broken of [
			() => Promise.reject(new Error("the whole call")),
			() => Promise.resolve([]),
			() => {
				throw new Error("thrown at once");
			},
		]) {
			const whole = entriesOf(plain);
			const calls: DispatchCalls = {
				combines: true,
				one: () => Promise.reject(new Error("unused")),
				many: broken,
			};
			// oxlint-disable-next-line no-await-in-loop -- one shape at a time
			const all = await settle(dispatch(whole.entries, calls, { ...live(), fallback: true }));
			expect(all.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
			expect(whole.attempts).toEqual([1, 1, 1]);
		}
	});

	it("refuses a lone read's slot that is no object as its own ANSWER_INVALID, asking nothing again", async () => {
		const w = await world();
		const read = must(w.reads[0], "read");
		const { entries, attempts } = entriesOf({ ...w, reads: [read] });
		const calls: DispatchCalls = {
			combines: true,
			one: () => Promise.reject(new Error("unused")),
			// SAFETY: a host's answer the contract does not allow, as a host could give it.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			many: () => Promise.resolve([null as unknown as ProviderAnswer]),
		};
		const [answer] = results(dispatch(entries, calls, { ...live(), fallback: true }));
		await expect(answer).rejects.toMatchObject({ code: "ANSWER_INVALID" });
		expect(attempts).toEqual([0]);
	});
});
