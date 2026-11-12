import type { Cell, WireQuery } from "../query/types";
import { zeroValues } from "../result/zero";
import { bucketLabels } from "../time/bucket";
import { comparisonQuery as compareQuery } from "../time/compare";
import { resolveRange, type Span } from "../time/range";
import { momentMicros } from "../time/temporal";
import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";
import { OracleError, type OracleInput } from "./data";

type Group = { key: readonly Primitive[]; value: Cell[] };
type Time = NonNullable<WireQuery["time"]>;

function querySpan(input: OracleInput, time: Time): Span {
	const span = resolveRange(time.range, momentMicros(input.now), input.calendar);
	if (span === undefined) throw new OracleError("RANGE_INVALID", "The date range is not valid.");
	return span;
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
	const zero = zeroValues(input.model, input.query);
	return bucketLabels(querySpan(input, time), time.grain, input.calendar).flatMap((label) =>
		ranked.map((dims) => {
			const key: Primitive[] = [label, ...dims];
			return byId.get(canonical(key)) ?? { key, value: zero };
		}),
	);
}

/** The query that reads the comparison span, when the query compares. */
export function comparisonQuery(
	input: OracleInput,
): { query: WireQuery; range: { from: string; to: string } } | undefined {
	const time = input.query.time;
	if (time?.compare === undefined) return undefined;
	return compareQuery(input.query, querySpan(input, time), input.calendar);
}
