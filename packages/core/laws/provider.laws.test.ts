import { describe, expect, it } from "vitest";
import { kitCases } from "../src/conformance/cases";
import { inputOf, same, settled } from "../src/conformance/check";
import { DATASET } from "../src/conformance/dataset";
import {
	type EngineInput,
	type ProviderAnswer,
	type ProviderRead,
	provideQuery,
	type QueryProvider,
} from "../src/engine/index";
import type { Cell, WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/segmented";
import { withoutGrain } from "../src/query/fold";

// The provider seam's law: a provider that answers each level as the oracle does, with the
// measures alone, gives the oracle's whole answer through `provideQuery`. So the calcs the
// library works out from a provider's levels, the buckets it fills, the comparison period it
// cuts and the row cap are the engine's own, on every case of the conformance kit: each query
// by each principal, under each lock, in each calendar.

const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };

type Rows = readonly (readonly Cell[])[];

/** A level's rows without their calc cells: a provider answers measures, not formulas. */
function measuresOnly(
	query: WireQuery,
	rows: Rows | undefined,
	lead: number,
): Cell[][] | undefined {
	return rows?.map((row) => row.slice(0, lead + query.measures.length));
}

/** The measures over every row of a range: the query without grain, groups, order or cut. */
function wholeOf(input: EngineInput, query: WireQuery): Cell[][] {
	const {
		dimensions: _d,
		order: _o,
		limit: _l,
		other: _x,
		calc: _c,
		...flat
	} = withoutGrain(query);
	return evaluate({ ...input, query: { ...flat, total: false }, data: DATASET.rows }).rows.map(
		(row) => [...row],
	);
}

/** The query over its comparison period: the same, its range that period, no comparison of its own. */
function periodBefore(
	query: WireQuery,
	time: NonNullable<WireQuery["time"]>,
	range: NonNullable<ProviderRead["compare"]>,
): WireQuery {
	const { compare: _compare, ...rest } = time;
	return { ...query, time: { ...rest, range } };
}

/** The levels of one period as a provider answers them: the oracle's, measures alone. */
function levelsOf(query: WireQuery, got: { rows: Rows; totals?: Rows; other?: Rows }) {
	const bucket = query.time?.grain === undefined ? 0 : 1;
	const totals = measuresOnly(query, got.totals, bucket);
	return {
		rows: measuresOnly(query, got.rows, bucket + (query.dimensions ?? []).length) ?? [],
		...(totals === undefined ? {} : { totals }),
		other: measuresOnly(query, got.other, bucket) ?? [],
	};
}

/** The comparison period's levels, when the request asks for it. */
function compareOf(input: EngineInput, request: ProviderRead, got: { rows: Rows; totals?: Rows }) {
	const { query } = request;
	if (request.compare === undefined || query.time === undefined) return {};
	const { other: _other, ...levels } = levelsOf(query, got);
	const before = periodBefore(query, query.time, request.compare);
	return { compare: { ...levels, whole: wholeOf(input, before) } };
}

/** A provider that reads every level from the oracle's answer to the request's query. */
function oracleProvider(input: EngineInput): QueryProvider {
	const answer = (request: ProviderRead): ProviderAnswer => {
		const { query, wants } = request;
		const { fill: _fill, ...sparse } = query;
		const asked = { ...sparse, total: query.total === true || wants.totals };
		const got = evaluate({ ...input, query: asked, data: DATASET.rows });
		return {
			...levelsOf(query, got),
			...(wants.whole ? { whole: wholeOf(input, query) } : {}),
			...(got.compare === undefined ? {} : compareOf(input, request, got.compare)),
		};
	};
	return { kind: "provider", answer: (request) => Promise.resolve(answer(request)) };
}

/** A dimension's own Other: the one shape a provider is not asked yet. */
const refused = (query: WireQuery) =>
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
	return [...kit, ...limited, ...wholes];
}

describe("a provider that answers each level as the oracle does", () => {
	const cases = providerCases();

	it("gives the oracle's whole answer, on every case a provider is asked", async () => {
		const wrong: string[] = [];
		let asked = 0;
		for (const c of cases.filter((k) => !refused(k.query))) {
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
		expect(wrong).toEqual([]);
	});

	it("refuses the shapes a provider is not asked yet, by name", async () => {
		const shapes = cases.filter((k) => refused(k.query)).slice(0, 20);
		expect(shapes.length).toBeGreaterThan(0);
		for (const c of shapes) {
			const input = inputOf(c, DATASET.now);
			// oxlint-disable-next-line no-await-in-loop -- one case at a time
			const got = await settled(() => provideQuery(input, oracleProvider(input), context));
			expect([{ error: "PROVIDER_UNSUPPORTED" }, { rows: [], unreadable: true }]).toContainEqual(
				typeof got === "object" && got !== null && "answer" in got ? got.answer : got,
			);
		}
	});
});
