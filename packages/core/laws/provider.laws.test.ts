import { describe, expect, it } from "vitest";
import { kitCases } from "../src/conformance/cases";
import { inputOf, same, settled } from "../src/conformance/check";
import { DATASET } from "../src/conformance/dataset";
import { provideQuery, type QueryProvider } from "../src/engine/index";
import { EngineError } from "../src/error/refusal";
import type { WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/segmented";
import { shareOf } from "../src/query/formulas";
import { oracleProvider } from "./oracle-provider";

// The provider seam's law: a provider that answers each level as the oracle does, with the
// measures alone, gives the oracle's whole answer through `provideQuery`. So the calcs the
// library works out from a provider's levels, the buckets it fills, the comparison period it
// cuts and the row cap are the engine's own, on every case of the conformance kit: each query
// by each principal, under each lock, in each calendar.

const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };

/** A dimension's own Other: answered by the library as queries the provider answers. */
const ownOther = (query: WireQuery) =>
	(query.dimensions ?? []).some((d) => d.limit !== undefined && d.other === true);

type Case = ReturnType<typeof kitCases>[number];

/**
 * The kit's cases, and the shapes it has none of that a provider now answers: each limited
 * dimension without its own Other, and each grained query with its whole.
 */
function providerCases(): Case[] {
	const kit = kitCases();
	const limited = kit.flatMap((c) => {
		const dims = c.query.dimensions ?? [];
		if (!dims.some((d) => d.limit !== undefined)) return [];
		const query = { ...c.query, dimensions: dims.map(({ other: _other, ...d }) => d) };
		return [{ ...c, name: `${c.name} (no own Other)`, query }];
	});
	const wholes = kit.flatMap((c) => {
		const { time } = c.query;
		if (time?.grain === undefined || time.whole === true) return [];
		return [
			{
				...c,
				name: `${c.name} (with whole)`,
				query: { ...c.query, time: { ...time, whole: true as const } },
			},
		];
	});
	const cut = kit.filter((c) => ownOther(c.query) && c.query.source === "job");
	const shared = cut.map((c) => ({
		...c,
		name: `${c.name} (a share of the total)`,
		query: { ...c.query, total: true, calc: [SHARE] },
	}));
	const compared = cut
		.filter((c) => COMPARED_ZONES.has(c.calendar.timezone))
		.map((c) => ({
			...c,
			name: `${c.name} (per day against the previous period, with its whole)`,
			query: { ...c.query, total: true, calc: [SHARE], time: COMPARED },
		}));
	return [...kit, ...limited, ...wholes, ...shared, ...compared];
}

/** UTC, and a zone whose clocks change inside the compared period (Nov 1 in New York). */
const COMPARED_ZONES = new Set(["UTC", "America/New_York"]);

/** A share of the total: it reads the uncut totals, now and in the comparison period. */
const SHARE = { id: "c1" as const, formula: shareOf("m1"), format: "percent" as const };

/** Two days against the two before, each with rows, with the whole range read too. */
const COMPARED = {
	dimension: "job.createdAt",
	grain: "day" as const,
	range: { from: "2026-11-03T00:00:00Z", to: "2026-11-05T00:00:00Z" },
	compare: "previous_period" as const,
	whole: true as const,
};

describe("a provider that answers each level as the oracle does", () => {
	const cases = providerCases();

	it("gives the oracle's whole answer, on every case a provider is asked", async () => {
		const wrong: string[] = [];
		let asked = 0;
		for (const c of cases) {
			const input = inputOf(c, DATASET.now);
			// oxlint-disable-next-line no-await-in-loop -- one case at a time
			const expected = await settled(() => {
				const {
					columns: _columns,
					unread: _unread,
					...rest
				} = evaluate({
					...input,
					data: DATASET.rows,
				});
				return rest;
			});
			// oxlint-disable-next-line no-await-in-loop -- one case at a time
			const got = await settled(
				async () => (await provideQuery(input, oracleProvider(input), context)).answer,
			);
			asked++;
			if (!same(expected, got)) wrong.push(c.name);
		}
		expect(asked).toBeGreaterThan(400);
		expect(cases.filter((k) => ownOther(k.query)).length).toBeGreaterThan(0);
		expect(wrong).toEqual([]);
	});

	it("gives a dimension's own Other where the provider answers no Other of the query's", async () => {
		const wrong: string[] = [];
		const shapes = cases.filter((k) => ownOther(k.query) && k.query.other !== true);
		for (const c of shapes) {
			const input = inputOf(c, DATASET.now);
			const provider = { ...oracleProvider(input), other: false as const };
			// oxlint-disable-next-line no-await-in-loop -- one case at a time
			const expected = await settled(() => answerOf(evaluate({ ...input, data: DATASET.rows })));
			// oxlint-disable-next-line no-await-in-loop -- one case at a time
			const got = await settled(async () => (await provideQuery(input, provider, context)).answer);
			if (!same(expected, got)) wrong.push(c.name);
		}
		expect(shapes.length).toBeGreaterThan(0);
		expect(wrong).toEqual([]);
	});

	it("answers every value of the field where the provider cannot filter by it", async () => {
		const wrong: string[] = [];
		const shapes = cases.filter((k) => ownOther(k.query)).slice(0, 40);
		for (const c of shapes) {
			const input = inputOf(c, DATASET.now);
			const provider = unfiltering(oracleProvider(input));
			const every = { ...input, query: everyValueOf(input.query), data: DATASET.rows };
			// oxlint-disable-next-line no-await-in-loop -- one case at a time
			const expected = await settled(() => answerOf(evaluate(every)));
			// oxlint-disable-next-line no-await-in-loop -- one case at a time
			const got = await settled(async () => (await provideQuery(input, provider, context)).answer);
			if (!same(expected, got)) wrong.push(c.name);
		}
		expect(shapes.length).toBeGreaterThan(0);
		expect(wrong).toEqual([]);
	});
});

/** The oracle's answer as `provideQuery` gives it: without its columns or what did not read. */
function answerOf(result: ReturnType<typeof evaluate>) {
	const { columns: _columns, unread: _unread, ...rest } = result;
	return rest;
}

/** A provider that refuses any query whose filter has a `not`: one that cannot filter a field so. */
function unfiltering(provider: QueryProvider): QueryProvider {
	const negates = (filter: unknown): boolean => JSON.stringify(filter ?? null).includes('"not":');
	return {
		...provider,
		answer: (request, at) =>
			negates(request.query.filters)
				? Promise.reject(new EngineError("PROVIDER_UNSUPPORTED", "No such filter here."))
				: provider.answer(request, at),
	};
}

/** The query with no cut on the dimension that keeps Other. */
function everyValueOf(query: WireQuery): WireQuery {
	const dimensions = (query.dimensions ?? []).map((d) => {
		if (d.other !== true) return d;
		const { limit: _limit, other: _other, rankBy: _rankBy, ...every } = d;
		return every;
	});
	return { ...query, dimensions };
}
