import { customReader } from "../engine/custom/reader";
import type { CustomSource, ReadContext } from "../engine/custom/request";
import { readQuery } from "../engine/segmented";
import type { EngineInput } from "../engine/types";
import { evaluate } from "../oracle/segmented";
import type { Moment } from "../time/temporal";
import { canonical } from "../value/canonical";
import { drillKitCases, type KitCase, kitCases } from "./cases";
import { DATASET } from "./dataset";
import { pagingCase, recordsCase } from "./records-cases";

/** What a host hands the kit: its custom source, and how to load the kit's dataset into its store. */
export type ConformanceHost = {
	source: CustomSource;
	/** Called once, before any case: put `DATASET` (rows, or its Postgres SQL) in the store. */
	load?: (dataset: typeof DATASET) => Promise<void>;
};

/** A case the host answered differently from the oracle. */
export type Mismatch = {
	name: string;
	case: Omit<KitCase, "name">;
	expected: unknown;
	got: unknown;
};

export type ConformanceReport = { cases: number; passed: number; mismatches: Mismatch[] };

/** Floats to nine significant digits, so sums in another order compare equal. */
export function rounded(value: unknown): unknown {
	if (typeof value === "number" && !Number.isInteger(value)) return Number(value.toPrecision(9));
	if (Array.isArray(value)) return value.map((v) => rounded(v));
	if (value !== null && typeof value === "object")
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
	return value;
}

/** An answer, or what was thrown instead, as plain data to compare. */
export async function settled(run: () => unknown): Promise<unknown> {
	try {
		return rounded(await run());
	} catch (error) {
		if (error instanceof Error && "code" in error) return { error: error.code };
		return { thrown: error instanceof Error ? error.message : String(error) };
	}
}

export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export type Run = { now: Moment; context: ReadContext; source: CustomSource };

export const inputOf = (c: KitCase, now: Moment): EngineInput => ({
	model: c.model ?? DATASET.model,
	query: c.query,
	principal: c.principal,
	locks: c.locks,
	now,
	calendar: c.calendar,
});

/** One case: the engine through the host's source against the oracle on the kit's rows. */
async function answerCase(c: KitCase, run: Run): Promise<Mismatch | undefined> {
	const input = inputOf(c, run.now);
	const expected = await settled(() => {
		const { columns: _columns, ...answer } = evaluate({ ...input, data: DATASET.rows });
		return answer;
	});
	const got = await settled(
		async () => (await readQuery(input, customReader(run.source, run.context))).answer,
	);
	const { name, ...shape } = c;
	return same(expected, got) ? undefined : { name, case: shape, expected, got };
}

/**
 * Runs the conformance kit against a host's custom source: loads the kit's dataset, then asks
 * every case (each query by each principal, under each lock, in each calendar; tenant isolation
 * and row policy among them) through the library and compares each answer with the oracle's on
 * the same rows. With `records`, the records behind each count are checked too.
 */
export async function checkConformance(
	host: ConformanceHost,
	options: { now?: Moment; context?: ReadContext } = {},
): Promise<ConformanceReport> {
	await host.load?.(DATASET);
	const run: Run = {
		now: options.now ?? DATASET.now,
		context: options.context ?? {
			signal: new AbortController().signal,
			deadline: Number.POSITIVE_INFINITY,
		},
		source: host.source,
	};
	const drills = drillKitCases();
	const cases = [...kitCases(), ...drills];
	const records =
		host.source.records === undefined
			? []
			: cases.filter((c) => c.query.source === "job" && c.name.startsWith("jobs by status"));
	// A drill's Items page through its rows, ties on the order included.
	const pages = host.source.records === undefined ? [] : drills;
	const results: (Mismatch | undefined)[] = [];
	for (const c of cases) {
		// oxlint-disable-next-line no-await-in-loop -- one case at a time, as a host's store serves them
		results.push(await answerCase(c, run));
	}
	for (const c of records) {
		// oxlint-disable-next-line no-await-in-loop -- one case at a time
		results.push(await recordsCase(c, run), await pagingCase(c, run));
	}
	for (const c of pages) {
		// oxlint-disable-next-line no-await-in-loop -- one case at a time
		results.push(await pagingCase(c, run));
	}
	const mismatches = results.filter((m) => m !== undefined);
	return { cases: results.length, passed: results.length - mismatches.length, mismatches };
}
