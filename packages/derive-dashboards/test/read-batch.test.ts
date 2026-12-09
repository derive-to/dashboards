import type {
	DashOptions,
	Doc,
	ProviderAnswer,
	ProviderRead,
	ReadContext,
	WireQuery,
} from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { boundedCall } from "../src/bounded";
import { deriveDashboards, queryProvider } from "../src/index";
import { readBatch } from "../src/read-batch";
import { type Body, call, doc } from "./fixture";
import { base, model, oracleAnswer, taskRead } from "./task-oracle";

// A request's reads of a provider that batches: asked together, each read's answer the same as
// asked alone, a merged read that fails asked again read by read, a cancelled stream stopping
// the host's work and starting no more, and an ended one letting later reads go straight through.

const q = (measures: string[], more: Partial<WireQuery> = {}): WireQuery => ({
	kind: "aggregate",
	source: "task",
	measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
	dimensions: [{ id: "d1", member: "task.status" }],
	...more,
});

/** Four queries a page asks at once: three share a scan, one reads no groups. */
const QUERIES = [
	q(["task.count"]),
	q(["task.count", "task.done"]),
	q(["task.count", "task.done"], { total: true }),
	q(["task.done"], { dimensions: [] }),
];

type Seen = { answer: ProviderRead[]; many: ProviderRead[][]; signals: AbortSignal[] };

type QueryOptions = NonNullable<DashOptions["query"]>;

const AT_ONCE: QueryOptions = { concurrency: 50 };

/** A value a test needs, or the test fails here. */
function must<T>(value: T | undefined | null, what: string): T {
	if (value === undefined || value === null) throw new Error(`No ${what}.`);
	return value;
}

/** A host call that never settles. */
const hang = () =>
	new Promise<never>(() => {
		// Never settles.
	});

/** Waits `ms` of real time, for reads in flight to reach the host. */
const pause = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

/** Each read's oracle answer, but an Error for every merged read (more than one measure). */
const failingMerged = (reads: readonly ProviderRead[]) =>
	Promise.resolve(
		reads.map((r) =>
			r.query.measures.length > 1 ? new Error("a merged read failed") : oracleAnswer(r),
		),
	);

function handlerWith(
	provider: (seen: Seen) => Parameters<typeof queryProvider>[0],
	query: QueryOptions = AT_ONCE,
) {
	const seen: Seen = { answer: [], many: [], signals: [] };
	const errors: unknown[] = [];
	const dash = deriveDashboards({
		...base,
		model,
		query,
		onError: (error) => errors.push(error),
		connections: { main: queryProvider(provider(seen)) },
	});
	return { dash, seen, errors };
}

const plain = (seen: Seen) => ({
	answer: (read: ProviderRead) => {
		seen.answer.push(read);
		return Promise.resolve(oracleAnswer(read));
	},
});

/**
 * A batch's answers, without what differs between any two requests: when each was computed and
 * how long it took, and the hash of the query bound at that request's now.
 */
async function batch(
	body: unknown,
	handler: (r: Request) => Promise<Response>,
): Promise<{ status: number; body: { results: Body["results"] } }> {
	const got = await call("/query/batch", "admin", body, { handler });
	const results = got.body.results.map((r) => {
		const { receipt, ...rest } = r as { receipt?: Record<string, unknown> };
		if (receipt === undefined) return rest;
		const { computedAt: _c, dataThrough: _d, durationMs: _m, queryHash: _h, ...kept } = receipt;
		return { ...rest, receipt: kept };
	});
	return { ...got, body: { ...got.body, results } };
}

describe("a provider that batches, through a batch of queries", () => {
	it("answers as a provider asked one read at a time, in fewer calls", async () => {
		const one = handlerWith(plain);
		const both = handlerWith((seen) => ({
			...plain(seen),
			combines: true,
			answerMany: (reads: readonly ProviderRead[]) => {
				seen.many.push([...reads]);
				return Promise.resolve(reads.map((r) => oracleAnswer(r)));
			},
		}));
		const alone = await batch({ queries: QUERIES }, one.dash.handler);
		const together = await batch({ queries: QUERIES }, both.dash.handler);
		expect(together.body.results).toEqual(alone.body.results);
		expect(alone.body.results.every((r) => r.error === undefined)).toBe(true);
		expect(one.seen.answer).toHaveLength(4);
		// One call: the three grouped reads merged into one, and the read with no groups.
		expect(both.seen.answer).toHaveLength(0);
		expect(both.seen.many).toHaveLength(1);
		expect(both.seen.many[0]).toHaveLength(2);
	});

	it("merges with `combines` alone, and sends every read in one call with `answerMany` alone", async () => {
		const combines = handlerWith((seen) => ({ ...plain(seen), combines: true }));
		const many = handlerWith((seen) => ({
			...plain(seen),
			answerMany: (reads: readonly ProviderRead[]) => {
				seen.many.push([...reads]);
				return Promise.resolve(reads.map((r) => oracleAnswer(r)));
			},
		}));
		const alone = await batch({ queries: QUERIES }, handlerWith(plain).dash.handler);
		expect((await batch({ queries: QUERIES }, combines.dash.handler)).body.results).toEqual(
			alone.body.results,
		);
		expect((await batch({ queries: QUERIES }, many.dash.handler)).body.results).toEqual(
			alone.body.results,
		);
		expect(combines.seen.answer).toHaveLength(2);
		expect(many.seen.many.map((reads) => reads.length)).toEqual([4]);
	});

	it("asks each read of a merged read that failed alone, and every answer is right", async () => {
		const alone = await batch({ queries: QUERIES }, handlerWith(plain).dash.handler);
		const failing = handlerWith((seen) => ({
			...plain(seen),
			combines: true,
			answerMany: failingMerged,
		}));
		const got = await batch({ queries: QUERIES }, failing.dash.handler);
		expect(got.body.results).toEqual(alone.body.results);
		expect(failing.seen.answer).toHaveLength(3);
		expect(failing.errors).toEqual([]);
	});

	it("waits batchWaitMs for reads; 0 sends them after one turn", async () => {
		const quick = handlerWith(
			(seen) => ({
				...plain(seen),
				answerMany: (reads: readonly ProviderRead[]) => {
					seen.many.push([...reads]);
					return Promise.resolve(reads.map((r) => oracleAnswer(r)));
				},
			}),
			{ concurrency: 50, batchWaitMs: 0 },
		);
		const got = await batch({ queries: QUERIES }, quick.dash.handler);
		expect(got.body.results.every((r) => r.error === undefined)).toBe(true);
		expect(quick.seen.many.flat()).toHaveLength(4);
	});
});

describe("a cancelled stream", () => {
	it("stops the host's call, starts no more reads, and logs nothing", async () => {
		let started = 0;
		const held = handlerWith(
			(seen) => ({
				...plain(seen),
				answerMany: (reads: readonly ProviderRead[], at: ReadContext) => {
					started += reads.length;
					seen.signals.push(at.signal);
					return hang();
				},
			}),
			{ concurrency: 1, batchWaitMs: 0 },
		);
		const response = await held.dash.handler(
			new Request("http://app.test/api/dashboards/query/batch", {
				method: "POST",
				headers: { "x-viewer": "admin" },
				body: JSON.stringify({ queries: QUERIES }),
			}),
		);
		const reader = must(response.body, "body").getReader();
		const pending = reader.read();
		await pause(20);
		expect(started).toBe(1);
		await reader.cancel();
		await pending.catch(() => null);
		await pause(20);
		expect(held.seen.signals[0]?.aborted).toBe(true);
		expect(started).toBe(1);
		expect(held.errors).toEqual([]);
	});
});

const byStatus = (measures: string[]) => ({
	kind: "aggregate" as const,
	source: "task",
	measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
	dimensions: [{ id: "d1" as const, member: "task.status" }],
});

/** The fixture's dashboard with four tiles on the task table: three share a scan. */
const board: Doc = {
	...doc,
	tabs: [
		{
			id: "main",
			title: "Overview",
			layout: ["byStatus", "doneByStatus", "both", "total"].map((widget, i) => ({
				widget,
				x: 0,
				y: i * 4,
				w: 6,
				h: 4,
			})),
		},
	],
	widgets: {
		...doc.widgets,
		doneByStatus: {
			kind: "bar",
			title: "Done by status",
			queries: { main: byStatus(["task.done"]) },
		},
		both: {
			kind: "table",
			title: "Both",
			queries: { main: byStatus(["task.count", "task.done"]) },
		},
		total: {
			kind: "number",
			title: "Tasks",
			queries: { main: { ...byStatus(["task.count"]), dimensions: [] } },
		},
	},
};

const TILES = {
	dashboardId: "default:board",
	tiles: ["byStatus", "doneByStatus", "both", "total"].map((widgetId) => ({ widgetId })),
};

/** A tile's answer without what differs between two requests: its receipt's times and its drill's seal. */
function steady(results: Body["results"]) {
	return results.map((r) => {
		const { receipt, drill, ...rest } = r as { receipt?: Record<string, unknown>; drill?: unknown };
		const {
			computedAt: _c,
			dataThrough: _d,
			durationMs: _m,
			queryHash: _h,
			...kept
		} = receipt ?? {};
		return { ...rest, receipt: kept, drills: drill !== undefined };
	});
}

describe("a provider that batches, through a dashboard's tiles", () => {
	it("answers the tiles as one read at a time does, a connection given as a function too", async () => {
		const seen: Seen = { answer: [], many: [], signals: [] };
		const shared = {
			...base,
			model,
			query: AT_ONCE,
			dashboards: [{ key: "board", document: board }],
		};
		const alone = deriveDashboards({
			...shared,
			connections: { main: queryProvider(plain(seen)) },
		});
		const together = deriveDashboards({
			...shared,
			connections: {
				main: () =>
					queryProvider({
						...plain(seen),
						combines: true,
						answerMany: (reads) => {
							seen.many.push([...reads]);
							return Promise.resolve(reads.map((r) => oracleAnswer(r)));
						},
					}),
			},
		});
		const one = await call("/dashboards/tiles", "admin", TILES, { handler: alone.handler });
		const both = await call("/dashboards/tiles", "admin", TILES, { handler: together.handler });
		expect(steady(both.body.results)).toEqual(steady(one.body.results));
		expect(one.body.results.every((r) => r.error === undefined)).toBe(true);
		expect(seen.many.length).toBeGreaterThan(0);
		expect(seen.many.flat().length).toBeLessThan(seen.answer.length);
	});
});

/** An answer for each read, but none ever for the read capped at `maxRows`: a host that hangs. */
const hangsOn =
	(maxRows: number) =>
	(r: ProviderRead): Promise<ProviderAnswer> =>
		r.maxRows === maxRows ? hang() : Promise.resolve({ rows: [["done", { t: "int", v: "2" }]] });

describe("a request's read batch", () => {
	const context = (signal: AbortSignal): ReadContext => ({ signal, deadline: Date.now() + 5000 });
	const answered: ProviderAnswer = { rows: [["done", { t: "int", v: "2" }]] };

	it("sends what is queued at close, and lets later reads go straight to the provider", async () => {
		const request = new Request("http://app.test/");
		const b = readBatch(request, 10_000);
		const many: number[] = [];
		const direct: number[] = [];
		const source = queryProvider({
			answer: () => {
				direct.push(1);
				return Promise.resolve(answered);
			},
			answerMany: (reads) => {
				many.push(reads.length);
				return Promise.resolve(reads.map(() => answered));
			},
		});
		const wrapped = b.provider("main", source, model);
		const read = taskRead(["task.count"]);
		const queued = wrapped.answer(read, context(b.signal));
		b.close();
		await expect(queued).resolves.toEqual(answered);
		expect(many).toEqual([1]);
		await wrapped.answer(read, context(b.signal));
		expect(direct).toEqual([1]);
		// A cancel after the end does nothing: a refresh still in flight keeps going.
		b.cancel();
		expect(b.signal.aborted).toBe(false);
	});

	it("rejects queued reads with the reason when cancelled, and refuses new ones", async () => {
		const b = readBatch(new Request("http://app.test/"), 10_000);
		const source = queryProvider({ answer: () => Promise.resolve(answered) });
		const wrapped = b.provider("main", { ...source, combines: true }, model);
		const read = taskRead(["task.count"]);
		const queued = wrapped.answer(read, context(b.signal));
		b.cancel();
		await expect(queued).rejects.toThrow("The stream was cancelled.");
		await expect(wrapped.answer(read, context(b.signal))).rejects.toThrow(
			"The stream was cancelled.",
		);
	});

	it("settles each read of a failed call on its own: an expired one never asked, a hung rerun at its deadline", async () => {
		const b = readBatch(new Request("http://app.test/"), 20);
		const asked: string[] = [];
		const source = queryProvider({
			answer: (r) => {
				asked.push(String(r.maxRows));
				return hangsOn(2)(r);
			},
			answerMany: () => Promise.reject(new Error("the whole call failed")),
		});
		const wrapped = b.provider("main", source, model);
		const of = (maxRows: number) => taskRead(["task.count"], maxRows);
		const bounded = (r: ProviderRead, ms: number) => {
			const at = { signal: b.signal, deadline: Date.now() + ms };
			return boundedCall(at, () => wrapped.answer(r, at));
		};
		const expired = bounded(of(1), 5);
		const hung = bounded(of(2), 120);
		const live = bounded(of(3), 5000);
		await expect(expired).rejects.toMatchObject({ code: "QUERY_TIMEOUT" });
		await expect(live).resolves.toEqual(answered);
		await expect(hung).rejects.toMatchObject({ code: "QUERY_TIMEOUT" });
		// The expired read left its queue before the call: only the other two were asked alone.
		expect(asked.toSorted()).toEqual(["2", "3"]);
	});

	it("keeps a read in flight when the stream ends, and stops it when the request then goes away", async () => {
		const request = new AbortController();
		const b = readBatch(new Request("http://app.test/", { signal: request.signal }), 0);
		const source = queryProvider({ answer: () => hang(), answerMany: () => hang() });
		const wrapped = b.provider("main", source, model);
		const r = taskRead(["task.count"], 5);
		const inFlight = wrapped.answer(r, context(b.signal));
		await pause(5);
		b.close();
		b.cancel();
		expect(b.signal.aborted).toBe(false);
		request.abort(new Error("gone"));
		expect(b.signal.aborted).toBe(true);
		await expect(inFlight).rejects.toThrow("gone");
	});

	it("drops a read past its deadline at the send, and sends the rest", async () => {
		const b = readBatch(new Request("http://app.test/"), 30);
		const many: number[] = [];
		const source = queryProvider({
			answer: () => Promise.resolve(answered),
			answerMany: (reads) => {
				many.push(reads.length);
				return Promise.resolve(reads.map(() => answered));
			},
		});
		const wrapped = b.provider("main", source, model);
		const read = taskRead(["task.count"]);
		const late = wrapped.answer(read, { signal: b.signal, deadline: Date.now() + 5 });
		const fine = wrapped.answer(read, context(b.signal));
		await expect(late).rejects.toMatchObject({ code: "QUERY_TIMEOUT" });
		await expect(fine).resolves.toEqual(answered);
		expect(many).toEqual([1]);
	});
});
