import { describe, expect, it } from "vitest";
import { kitCases } from "../src/conformance/cases";
import { inputOf, same, settled } from "../src/conformance/check";
import { DATASET } from "../src/conformance/dataset";
import {
	checkProviderAnswer,
	combineKey,
	type DispatchEntry,
	dispatch,
	type EngineInput,
	type Identity,
	keyParts,
	measureIdentity,
	type ProviderAnswer,
	type ProviderLevels,
	type ProviderRead,
	provideQuery,
	type QueryProvider,
} from "../src/engine/index";
import { checkCombined, memberAnswer, planReads } from "../src/engine/provider/combine";
import type { WireQuery } from "../src/index";
import { canonical } from "../src/value/canonical";
import { oracleProvider } from "./oracle-provider";

// The planner's law: reads a provider that `combines` is asked as one, each cut back out, give
// exactly what each gives asked alone. Checked against the oracle provider (each level as the
// oracle computes it) on every read the library asks for every case of the conformance kit, each
// read with siblings that differ only in their measures: renamed and labelled, one more measure
// (with a filter of its own or not), a measure twice, another first measure, other levels wanted,
// and an empty order beside an absent one. Then each part of the key and each exclusion, taken
// out, must make the law fail: a law too loose to fail proves nothing.

const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };

type Measure = WireQuery["measures"][number];

/** Every read `provideQuery` asks the oracle for, for one case. */
async function readsOf(input: EngineInput): Promise<ProviderRead[]> {
	const oracle = oracleProvider(input);
	const asked: ProviderRead[] = [];
	const recorder: QueryProvider = {
		kind: "provider",
		answer: (read, at) => {
			asked.push(read);
			return oracle.answer(read, at);
		},
	};
	await provideQuery(input, recorder, context).catch(() => null);
	return asked;
}

/** The measures a read's source has, and the first of them with a filter of its own. */
function poolOf(input: EngineInput, source: string): Measure[] {
	const def = input.model.sources[source];
	if (def === undefined) return [];
	const plain = Object.keys(def.measures).map((m) => ({
		id: "m1" as const,
		measure: `${source}.${m}`,
	}));
	const dim = Object.entries(def.dimensions).find(([, d]) => d.kind === "string")?.[0];
	const [first] = plain;
	return dim === undefined || first === undefined
		? plain
		: [...plain, { ...first, filter: { member: `${source}.${dim}`, op: "notSet", values: [] } }];
}

/**
 * The read with `measures` in place of its own, each aliased by its place (`m1`, `m2`, as a query
 * must), its order following the measure it named, which keeps its place.
 */
function withMeasures(read: ProviderRead, measures: readonly Measure[]): ProviderRead {
	const named = measures.map((m, i) => ({ ...m, id: `m${i + 1}` as const }));
	const renamed = new Map<string, string>(
		read.query.measures.map((m, i) => [m.id, named[i]?.id ?? m.id]),
	);
	const order = read.query.order?.map((e) => ({ ...e, by: renamed.get(e.by) ?? e.by }));
	const { order: _order, ...rest } = read.query;
	// SAFETY: the aliases are `m{n}` and the order names the same measures and dimensions.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const query = {
		...rest,
		measures: named,
		...(order === undefined ? {} : { order }),
	} as WireQuery;
	return { ...read, query };
}

/**
 * Reads that differ from `read` in their order or a dimension's cut: an empty order beside an
 * absent one, ranked by `m1` and by another measure called `m1`, and a cut one value wider.
 * None may be asked as one with `read`.
 */
function rankedSiblings(read: ProviderRead, extra: Measure | undefined): ProviderRead[] {
	const out: ProviderRead[] = [];
	const dims = read.query.dimensions ?? [];
	if (read.query.order === undefined && dims.length > 0) {
		out.push({ ...read, query: { ...read.query, order: [] } });
		const byFirst = [{ by: "m1" as const, dir: "desc" as const }];
		out.push({ ...read, query: { ...read.query, order: byFirst } });
		const other =
			extra === undefined ? undefined : withMeasures(read, [extra, ...read.query.measures]);
		if (other !== undefined) out.push({ ...other, query: { ...other.query, order: byFirst } });
	}
	if (dims.some((d) => d.limit !== undefined)) {
		const wider = dims.map((d) => (d.limit === undefined ? d : { ...d, limit: d.limit + 1 }));
		out.push({ ...read, query: { ...read.query, dimensions: wider } });
	}
	return out;
}

/** Reads that differ from `read` only in their measures, levels or labels. */
function siblingsOf(input: EngineInput, read: ProviderRead): ProviderRead[] {
	const own = read.query.measures;
	const pool = poolOf(input, read.query.source);
	const extra = pool.find((p) => !own.some((m) => measureIdentity(m) === measureIdentity(p)));
	const filtered = pool.find((p) => p.filter !== undefined);
	const [first] = own;
	const out: ProviderRead[] = [
		withMeasures(
			read,
			own.map((m) => ({ ...m, label: `as ${m.measure}` })),
		),
	];
	if (extra !== undefined) out.push(withMeasures(read, [...own, extra]));
	if (filtered !== undefined) out.push(withMeasures(read, [...own, filtered]));
	if (first !== undefined) out.push(withMeasures(read, [...own, first]));
	if (extra !== undefined) out.push(withMeasures(read, [extra, ...own]));
	const { calc: _calc, total: _total, ...plain } = read.query;
	const totals = !read.wants.totals;
	out.push(
		{
			...read,
			wants: { ...read.wants, totals },
			query: { ...plain, ...(totals ? { total: true } : {}) },
		},
		...rankedSiblings(read, extra),
	);
	return out.filter((r) => r.query.measures.length <= 20);
}

/** The levels of one period the read asked for, which is all the contract promises. */
function wantedLevels(read: ProviderRead, levels: ProviderLevels, withOther: boolean) {
	const { wants } = read;
	return {
		rows: levels.rows,
		...(wants.totals && levels.totals !== undefined ? { totals: levels.totals } : {}),
		...(wants.whole && levels.whole !== undefined ? { whole: levels.whole } : {}),
		...(withOther && wants.other && levels.other !== undefined ? { other: levels.other } : {}),
	};
}

/** An answer as the library reads it, of the levels the read asked for alone (its contract). */
function readOf(input: EngineInput, read: ProviderRead, answer: ProviderAnswer) {
	const before = read.compare === undefined ? undefined : answer.compare;
	const own = {
		...wantedLevels(read, answer, true),
		...(before === undefined ? {} : { compare: wantedLevels(read, before, false) }),
		...(answer.truncated === true ? { truncated: true } : {}),
	};
	return checkProviderAnswer(input.model, read, own);
}

type How = { key: (read: ProviderRead) => string | undefined; identity: Identity };

/** Each read asked alone, and all of them through `dispatch` as a provider that combines. */
async function compareAll(input: EngineInput, reads: readonly ProviderRead[], how?: How) {
	const oracle = oracleProvider(input);
	const entries: DispatchEntry[] = reads.map((read) => ({
		read,
		model: input.model,
		attempt: () => oracle.answer(read, context),
	}));
	const calls = { combines: true, one: (read: ProviderRead) => oracle.answer(read, context) };
	const results =
		how === undefined
			? dispatch(entries, calls, { ...context, fallback: false })
			: mutatedDispatch(entries, calls, how);
	const wrong: string[] = [];
	for (const [i, read] of reads.entries()) {
		// oxlint-disable-next-line no-await-in-loop -- one read at a time
		const alone = await settled(async () =>
			readOf(input, read, await oracle.answer(read, context)),
		);
		// oxlint-disable-next-line no-await-in-loop -- one read at a time
		const together = await settled(async () =>
			readOf(input, read, await (results[i] ?? Promise.reject(new Error("No result.")))),
		);
		if (!same(alone, together)) wrong.push(canonical(read.query));
	}
	return wrong;
}

/**
 * `dispatch` with a mutated planner: the same send, with `planReads` given another key or
 * measure identity. Built from the exported planner, so it is the code under test, mutated.
 */
function mutatedDispatch(
	entries: readonly DispatchEntry[],
	calls: { one: (read: ProviderRead) => Promise<ProviderAnswer> },
	how: How,
): Promise<ProviderAnswer>[] {
	const groups = planReads(
		entries.map((e) => e.read),
		how,
	);
	const results: Promise<ProviderAnswer>[] = [];
	for (const group of groups) {
		const answered = calls.one(group.read);
		for (const member of group.members) {
			const entry = entries[member.at];
			if (entry === undefined) continue;
			results[member.at] =
				group.members.length === 1
					? answered
					: answered.then((answer) => {
							checkCombined(answer, group.read);
							return memberAnswer(answer, entry.read, member);
						});
		}
	}
	return results;
}

/** Each case with the reads the library asks for it, and their siblings. */
async function world() {
	const out: { input: EngineInput; reads: ProviderRead[] }[] = [];
	// The kit's cases, and each with a dimension's own limit but no Other of its own, which a
	// provider is asked as it is (a dimension's own Other is asked as plain reads).
	const cases = kitCases().flatMap((c) => {
		const dims = c.query.dimensions ?? [];
		if (!dims.some((d) => d.limit !== undefined)) return [c];
		const query = { ...c.query, dimensions: dims.map(({ other: _other, ...d }) => d) };
		return [c, { ...c, query }];
	});
	for (const c of cases) {
		const input = inputOf(c, DATASET.now);
		// oxlint-disable-next-line no-await-in-loop -- one case at a time
		const asked = await readsOf(input);
		const reads = asked.flatMap((read) => [read, ...siblingsOf(input, read)]);
		if (reads.length > 0) out.push({ input, reads });
	}
	return out;
}

const WORLD = await world();

/** How many groups of more than one read the planner makes over the world. */
function combined(how?: How) {
	let groups = 0;
	for (const { reads } of WORLD)
		groups += planReads(reads, how ?? { key: combineKey, identity: measureIdentity }).filter(
			(g) => g.members.length > 1,
		).length;
	return groups;
}

async function wrongIn(how?: How) {
	const wrong: string[] = [];
	// oxlint-disable-next-line no-await-in-loop -- one case at a time
	for (const { input, reads } of WORLD) wrong.push(...(await compareAll(input, reads, how)));
	return wrong;
}

/** A key with one of its parts changed: `change` edits the parts before they are written. */
const keyWith =
	(change: (parts: NonNullable<ReturnType<typeof keyParts>>, read: ProviderRead) => object) =>
	(read: ProviderRead) => {
		const parts = keyParts(read);
		return parts === null ? undefined : canonical(change(parts, read));
	};

function withoutOrder(query: WireQuery): WireQuery {
	const { order: _order, ...rest } = query;
	return rest;
}

describe("reads asked as one, each cut back out", () => {
	it("give each read exactly its answer alone, on every read of every case and its siblings", async () => {
		expect(combined()).toBeGreaterThan(200);
		expect(await wrongIn()).toEqual([]);
	});

	it("never merge an empty order with an absent one", () => {
		for (const { reads } of WORLD)
			for (const read of reads) {
				const never = combineKey(read) === undefined;
				if (never || read.query.order !== undefined || (read.query.dimensions?.length ?? 0) === 0)
					continue;
				expect(combineKey({ ...read, query: { ...read.query, order: [] } })).not.toBe(
					combineKey(read),
				);
			}
	});
});

describe("each guard of the planner, taken out, breaks the law", () => {
	const plain = { key: combineKey, identity: measureIdentity };

	it("without the first measure, reads ranked by different defaults merge", async () => {
		const how = { ...plain, key: keyWith(({ first: _first, ...rest }) => rest) };
		expect(await wrongIn(how)).not.toEqual([]);
	});

	it("with the order in aliases, reads ranked by different measures of one name merge", async () => {
		const how = {
			...plain,
			key: keyWith((parts, read) => ({ ...parts, order: read.query.order ?? null })),
		};
		expect(await wrongIn(how)).not.toEqual([]);
	});

	it("with an empty order taken as absent, a ranked read and an unranked one merge", async () => {
		const how = {
			...plain,
			key: (read: ProviderRead) =>
				combineKey(
					read.query.order?.length === 0 ? { ...read, query: withoutOrder(read.query) } : read,
				),
		};
		expect(await wrongIn(how)).not.toEqual([]);
	});

	it("with a measure's filter not in its identity, a filtered measure reads as the plain one", async () => {
		const identity: Identity = (m) => {
			const { filter: _filter, ...rest } = m;
			return measureIdentity(rest);
		};
		const how = { identity, key: (read: ProviderRead) => combineKey(read, identity) };
		expect(await wrongIn(how)).not.toEqual([]);
	});

	it("with a dimension's own cut allowed, reads of other cuts merge", async () => {
		const uncut = (read: ProviderRead): ProviderRead => ({
			...read,
			query: {
				...read.query,
				...(read.query.dimensions === undefined
					? {}
					: {
							dimensions: read.query.dimensions.map(
								({ limit: _l, rankBy: _r, other: _o, ...d }) => d,
							),
						}),
			},
		});
		const how = { ...plain, key: (read: ProviderRead) => combineKey(uncut(read)) };
		expect(await wrongIn(how)).not.toEqual([]);
	});
});
