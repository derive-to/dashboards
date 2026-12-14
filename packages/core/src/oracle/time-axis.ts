import type { Cell } from "../query/types";
import { zeroValues } from "../result/zero";
import { bucketLabels } from "../time/bucket";
import { comparisonQuery } from "../time/compare";
import { resolveRange, type Span } from "../time/range";
import { momentMicros } from "../time/temporal";
import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";
import { OracleError, type OracleInput } from "./data";

type Group = { key: readonly Primitive[]; value: Cell[] };

export function periods(input: OracleInput) {
	const { query, calendar, now } = input;
	if (query.time === undefined) return { span: undefined, second: undefined };
	const span = resolveRange(query.time.range, momentMicros(now), calendar);
	if (span === undefined) throw new OracleError("RANGE_INVALID", "The date range is not valid.");
	return { span, second: comparisonQuery(query, span, calendar) };
}

/**
 * With `fill: "zero"` and a grain, every bucket of the range is present for every kept group:
 * a missing one gets 0 for counts and sums and null for the rest. Order: bucket, then rank.
 */
export function fillBuckets(
	input: OracleInput,
	span: Span | undefined,
	groups: readonly Group[],
	ranked: readonly (readonly Primitive[])[],
): Group[] {
	const time = input.query.time;
	if (span === undefined || input.query.fill !== "zero" || time?.grain === undefined)
		return [...groups];
	const byId = new Map(groups.map((g) => [canonical(g.key), g]));
	const zero = zeroValues(input.model, input.query);
	return bucketLabels(span, time.grain, input.calendar).flatMap((label) =>
		ranked.map((dims) => {
			const key: Primitive[] = [label, ...dims];
			return byId.get(canonical(key)) ?? { key, value: zero };
		}),
	);
}
