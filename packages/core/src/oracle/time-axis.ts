import type { Cell, WireQuery } from "../query/types";
import { bucketLabel, fromLocal, shiftedStart } from "../time/bucket";
import { comparisonSpan } from "../time/compare";
import { formatTextTime } from "../time/instant";
import { resolveRange, type Span } from "../time/range";
import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";
import { OracleError, type OracleInput } from "./data";
import { zeroValues } from "./zero";

type Group = { key: readonly Primitive[]; value: Cell[] };
type Time = NonNullable<WireQuery["time"]>;

function querySpan(input: OracleInput, time: Time): Span {
	const span = resolveRange(time.range, input.now, input.clock.calendar, input.clock.offsetAt);
	if (span === undefined) throw new OracleError("RANGE_INVALID", "The date range is not valid.");
	return span;
}

/** Every bucket label a span touches, in order, including a partial first bucket. */
function bucketLabels(input: OracleInput, span: Span, grain: NonNullable<Time["grain"]>): string[] {
	const clock = input.clock;
	const labels: string[] = [];
	let at = fromLocal(shiftedStart(span.from, grain, 0, clock), clock.offsetAt);
	while (at < span.to) {
		labels.push(bucketLabel(Math.max(at, span.from), grain, clock.calendar, clock.offsetAt));
		at = fromLocal(shiftedStart(at, grain, 1, clock), clock.offsetAt);
	}
	return labels;
}

/**
 * With `fill: "zero"` and a grain, every bucket of the range is present for every kept group:
 * a missing one gets 0 for counts and sums and null for the rest. Order: bucket, then rank.
 */
export function fillBuckets(
	input: OracleInput,
	groups: readonly Group[],
	ranked: readonly (readonly Primitive[])[],
): Group[] {
	const time = input.query.time;
	if (input.query.fill !== "zero" || time?.grain === undefined) return [...groups];
	const byId = new Map(groups.map((g) => [canonical(g.key), g]));
	const zero = zeroValues(input);
	return bucketLabels(input, querySpan(input, time), time.grain).flatMap((label) =>
		ranked.map((dims) => {
			const key: Primitive[] = [label, ...dims];
			return byId.get(canonical(key)) ?? { key, value: zero };
		}),
	);
}

/** The query that reads the comparison span: same shape, no limit, no comparison of its own. */
export function comparisonQuery(
	input: OracleInput,
): { query: WireQuery; range: { from: string; to: string } } | undefined {
	const time = input.query.time;
	if (time?.compare === undefined) return undefined;
	const span = comparisonSpan(time, querySpan(input, time), input.clock);
	const range = { from: formatTextTime(span.from), to: formatTextTime(span.to) };
	const { compare: _compare, ...rest } = time;
	const { limit: _limit, other: _other, ...query } = input.query;
	return { query: { ...query, time: { ...rest, range } }, range };
}
