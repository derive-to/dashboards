import { DATASET } from "../src/conformance/dataset";
import type { EngineInput, ProviderAnswer, ProviderRead, QueryProvider } from "../src/engine/index";
import type { Cell, WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/segmented";
import { withoutGrain } from "../src/query/fold";

// A provider that answers each level as the oracle does, with the measures alone: the reference
// a provider's laws are checked against (`provider.laws`, `combine.laws`).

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

/**
 * The comparison period's levels, when the request asks for it: the query over the range the
 * request names, every group of it, with no limit or Other, as the oracle compares.
 */
function compareOf(input: EngineInput, request: ProviderRead, asked: WireQuery) {
	const { query } = request;
	if (request.compare === undefined || asked.time === undefined) return {};
	const { limit: _limit, other: _x, ...open } = asked;
	const before = periodBefore(open, asked.time, request.compare);
	const got = evaluate({ ...input, query: before, data: DATASET.rows });
	const { other: _other, ...levels } = levelsOf(query, got);
	return {
		compare: { ...levels, ...(request.wants.whole ? { whole: wholeOf(input, before) } : {}) },
	};
}

/**
 * The case's input as the request scopes it: its own principal, locks, required filters and
 * calendar, so reads of other viewers or scopes are answered as theirs.
 */
const scoped = (input: EngineInput, request: ProviderRead): EngineInput => ({
	...input,
	principal: request.principal,
	locks: request.lock,
	required: request.required,
	calendar: request.calendar,
});

/** A provider that reads every level from the oracle's answer to the request's query. */
export function oracleProvider(input: EngineInput): QueryProvider {
	const answer = (request: ProviderRead): ProviderAnswer => {
		const at = scoped(input, request);
		const { query, wants } = request;
		const { fill: _fill, ...sparse } = query;
		const asked = { ...sparse, total: query.total === true || wants.totals };
		const got = evaluate({ ...at, query: asked, data: DATASET.rows });
		const levels = levelsOf(query, got);
		// The first `maxRows` groups, and `truncated` past them, as the contract says.
		const cut = levels.rows.length > request.maxRows;
		return {
			...levels,
			rows: levels.rows.slice(0, request.maxRows),
			...(wants.whole ? { whole: wholeOf(at, query) } : {}),
			...compareOf(at, request, asked),
			...(cut ? { truncated: true } : {}),
		};
	};
	return { kind: "provider", answer: (request) => Promise.resolve(answer(request)) };
}
