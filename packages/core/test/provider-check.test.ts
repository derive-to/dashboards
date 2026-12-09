import { describe, expect, it } from "vitest";
import { oracleProvider } from "../laws/oracle-provider";
import { kitCases } from "../src/conformance/cases";
import { inputOf } from "../src/conformance/check";
import { DATASET } from "../src/conformance/dataset";
import { checkProvider } from "../src/conformance/provider-check";
import {
	checkProviderAnswer,
	type EngineInput,
	type ProviderAnswer,
	type ProviderRead,
	provideQuery,
	type QueryProvider,
} from "../src/engine/index";
import { EngineError } from "../src/error/refusal";

// A host's check of its provider's `combines` and `answerMany`, and the stop a provider read
// passes through: a timeout or an abort is never a host failure, and never a reason to ask again.

const live = () => ({ signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY });

/** A grouped job case with no own cut, and three reads of it that differ only in their measures. */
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

/** A value a test needs, or the test fails here. */
function must<T>(value: T | undefined, what: string): T {
	if (value === undefined) throw new Error(`No ${what}.`);
	return value;
}

/** A provider whose own order is by the last measure it carries: a merged read ranks otherwise. */
const reorderingOf = (oracle: QueryProvider): QueryProvider => ({
	kind: "provider",
	combines: true,
	answer: async (read, at) => {
		const answer = await oracle.answer(read, at);
		const last = (row: readonly unknown[]) => Number(row.at(-1) ?? 0);
		return { ...answer, rows: answer.rows.toSorted((a, b) => last(a) - last(b)) };
	},
});

/** A provider that refuses a read of more than two measures, which a merged read is. */
const narrowOf = (oracle: QueryProvider): QueryProvider => ({
	kind: "provider",
	combines: true,
	answer: (read, at) =>
		read.query.measures.length > 2
			? Promise.reject(new EngineError("PROVIDER_UNSUPPORTED", "Too many measures."))
			: oracle.answer(read, at),
});

/** A provider that rejects every read with `error`, counting its calls. */
function rejecting(error: Error) {
	const seen = { calls: 0 };
	const provider: QueryProvider = {
		kind: "provider",
		answer: () => {
			seen.calls++;
			return Promise.reject(error);
		},
	};
	return { provider, seen };
}

const PLAIN = kitCases().find((k) => k.query.source === "job" && k.query.calc === undefined);
const OWN_OTHER = kitCases().find((k) =>
	(k.query.dimensions ?? []).some((d) => d.limit !== undefined && d.other === true),
);

describe("checkProvider", () => {
	it("finds no difference for a provider that keeps the contract, in fewer calls", async () => {
		const w = await world();
		const many: QueryProvider = {
			...w.oracle,
			combines: true,
			answerMany: (reads, at) => Promise.all(reads.map((r) => w.oracle.answer(r, at))),
		};
		for (const provider of [{ ...w.oracle, combines: true }, many]) {
			// oxlint-disable-next-line no-await-in-loop -- one provider at a time
			const check = await checkProvider(provider, { model: w.input.model, reads: w.reads });
			expect(check.differences.map((d) => [d.level, d.alone, d.together])).toEqual([]);
			expect(check.calls).toBe(1);
		}
	});

	it("finds the rows of a provider whose order reads every measure it is asked", async () => {
		const w = await world();
		const check = await checkProvider(reorderingOf(w.oracle), {
			model: w.input.model,
			reads: w.reads,
		});
		expect(check.differences.map((d) => d.level)).toContain("rows");
	});

	it("finds a merged read the provider refuses, which alone it answers", async () => {
		const w = await world();
		const check = await checkProvider(narrowOf(w.oracle), { model: w.input.model, reads: w.reads });
		expect(check.differences.map((d) => d.level)).toEqual(["refusal", "refusal", "refusal"]);
	});
});

/**
 * A provider that gives a merged read's count as a plain number, a lone read's as the oracle's
 * typed whole number (`{ t: "int", v }`): both read as the same count, and differ as cells.
 */
const textOf = (oracle: QueryProvider): QueryProvider => ({
	kind: "provider",
	combines: true,
	answer: async (read, at) => {
		const answer = await oracle.answer(read, at);
		if (read.query.measures.length < 3) return answer;
		// The count, after the group's key, as a plain number.
		const plain = (c: unknown, i: number) =>
			i === 1 && typeof c === "object" && c !== null && "v" in c ? Number(c.v) : c;
		// SAFETY: only the count's cell changes, to a number.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return {
			...answer,
			rows: answer.rows.map((row) => row.map((c, i) => plain(c, i))) as ProviderAnswer["rows"],
		};
	},
});

describe("checkProvider, cell by cell", () => {
	it("finds a count given as a plain number together and typed alone: cells compare as given", async () => {
		const w = await world();
		const check = await checkProvider(textOf(w.oracle), { model: w.input.model, reads: w.reads });
		expect(check.differences.map((d) => d.level)).toContain("rows");
	});

	it("reports a slot that is no object as a refusal, not a crash", async () => {
		const w = await world();
		const apart = w.reads.map((r, i) => ({ ...r, maxRows: 100 + i }));
		const broken: QueryProvider = {
			...w.oracle,
			// SAFETY: a host's answer the contract does not allow, as a host could give it.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			answerMany: (reads) => Promise.resolve(reads.map(() => null as unknown as ProviderAnswer)),
		};
		const check = await checkProvider(broken, { model: w.input.model, reads: apart });
		expect(check.differences.map((d) => [d.level, d.together])).toEqual([
			["refusal", "ANSWER_INVALID"],
			["refusal", "ANSWER_INVALID"],
			["refusal", "ANSWER_INVALID"],
		]);
	});

	it("refuses an answer whose comparison is no object", async () => {
		const w = await world();
		const read = must(w.reads[0], "read");
		const answer = { ...(await w.oracle.answer(read, live())), compare: null };
		expect(() =>
			checkProviderAnswer(w.input.model, { ...read, compare: { from: "a", to: "b" } }, answer),
		).toThrow(expect.objectContaining({ code: "ANSWER_INVALID" }));
	});
});

/** The ranks answer; the first read with the cut's filters finds the request gone. */
function rankThenGone(
	rank: boolean,
	answer: () => Promise<ProviderAnswer>,
	stop: AbortController,
): Promise<ProviderAnswer> {
	if (rank) return answer();
	stop.abort(new Error("gone"));
	return Promise.reject(new Error("cancelled by the driver"));
}

/** The oracle, and the same with a comparison of `null` on every read that asks for none. */
function withStrayCompare(oracle: QueryProvider): QueryProvider {
	return {
		kind: "provider",
		answer: async (read, at) => {
			const answer = await oracle.answer(read, at);
			// SAFETY: a level the contract does not allow, on a read that did not ask for it.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			return read.compare === undefined
				? ({ ...answer, compare: null } as unknown as ProviderAnswer)
				: answer;
		},
	};
}

describe("a level a read did not ask for", () => {
	it("is never read, on a dimension's own Other with its totals read apart", async () => {
		const c = must(OWN_OTHER, "case");
		const input = inputOf({ ...c, query: { ...c.query, total: true } }, DATASET.now);
		const oracle = oracleProvider(input);
		const exact = await provideQuery(input, oracle, live());
		const stray = await provideQuery(input, withStrayCompare(oracle), live());
		expect(stray.answer).toEqual(exact.answer);
	});
});

describe("a stopped provider read", () => {
	const timeout = () => Object.assign(new Error("past its deadline"), { code: "QUERY_TIMEOUT" });

	it("passes a timeout through as itself, on a plain read", async () => {
		const error = timeout();
		const { provider, seen } = rejecting(error);
		await expect(
			provideQuery(inputOf(must(PLAIN, "case"), DATASET.now), provider, live()),
		).rejects.toBe(error);
		expect(seen.calls).toBe(1);
	});

	it("passes a timeout through on a dimension's own Other, and asks no read again as every value", async () => {
		const error = timeout();
		const c = must(OWN_OTHER, "case");
		const { provider, seen } = rejecting(error);
		await expect(provideQuery(inputOf(c, DATASET.now), provider, live())).rejects.toBe(error);
		// Its ranks are asked at once; none is asked again.
		expect(seen.calls).toBeLessThanOrEqual(must(c.query.dimensions, "dimensions").length);
	});

	it("passes an abort during a dimension's own Other through, and asks no read again as every value", async () => {
		const c = must(OWN_OTHER, "case");
		const input = inputOf(c, DATASET.now);
		const oracle = oracleProvider(input);
		const stop = new AbortController();
		const asked: number[] = [];
		const dims = must(c.query.dimensions, "dimensions").filter((d) => d.limit !== undefined).length;
		const provider: QueryProvider = {
			kind: "provider",
			answer: (read, at) => {
				asked.push(asked.length);
				return rankThenGone(asked.length <= dims, () => oracle.answer(read, at), stop);
			},
		};
		const at = { signal: stop.signal, deadline: Number.POSITIVE_INFINITY };
		await expect(provideQuery(input, provider, at)).rejects.toThrow("cancelled by the driver");
		// Each limited dimension's rank, then the kept values and the rest: never every value again.
		expect(asked.length).toBe(dims + 2);
	});

	it("passes an abort through, and calls a late host error after a deadline a host failure", async () => {
		const c = must(PLAIN, "case");
		const stop = new AbortController();
		const reason = new Error("gone");
		const aborting: QueryProvider = {
			kind: "provider",
			answer: () => {
				stop.abort(reason);
				return Promise.reject(new Error("cancelled by the driver"));
			},
		};
		const at = { signal: stop.signal, deadline: Number.POSITIVE_INFINITY };
		await expect(provideQuery(inputOf(c, DATASET.now), aborting, at)).rejects.toThrow(
			"cancelled by the driver",
		);
		const late: QueryProvider = {
			kind: "provider",
			answer: () => Promise.reject(new Error("the host broke")),
		};
		// Past its deadline, and still the host's own failure: core reads no clock.
		const past = { signal: new AbortController().signal, deadline: 0 };
		await expect(provideQuery(inputOf(c, DATASET.now), late, past)).rejects.toMatchObject({
			code: "PROVIDER_FAILED",
		});
	});
});
