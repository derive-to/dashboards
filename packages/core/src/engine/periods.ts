import { readsPrevious } from "../result/calc";
import { comparisonQuery } from "../time/compare";
import type { Span } from "../time/range";
import { spanOf } from "./checks";
import { type Base, passFor } from "./context";
import { type Answered, answered } from "./levels";
import { both, type Pass, type Reads } from "./reader";
import type { EngineInput } from "./types";

/**
 * The query's pass and its comparison period's, which the first reads when a calc changes;
 * paired when the store reads both periods in one statement per level (`Store.pair`).
 */
export function passes(base: Base, input: EngineInput) {
	const span = spanOf(input, input.query);
	const second =
		span === undefined ? undefined : comparisonQuery(input.query, span, input.calendar);
	const earlier = second === undefined ? undefined : spanOf(input, second.query);
	const pair =
		second === undefined
			? undefined
			: base.store.pair?.({ query: input.query, span }, { query: second.query, span: earlier });
	const given = (reads: Reads | undefined, at: Span | undefined) =>
		reads === undefined ? undefined : { span: at, reads };
	const plain = passFor(base, input.query, given(pair?.[0], span));
	const before =
		second === undefined ? undefined : passFor(base, second.query, given(pair?.[1], earlier));
	const reads = before !== undefined && readsPrevious(input.query);
	return { first: reads ? { ...plain, previous: before } : plain, second, before };
}

/** Each pass reads its totals from the matching pass of `whole`, when there is one. */
export function withWhole(
	own: ReturnType<typeof passes>,
	whole: ReturnType<typeof passes> | undefined,
) {
	if (whole === undefined) return own;
	const { first, before } = own;
	return {
		...own,
		first: { ...first, whole: whole.first },
		before:
			before === undefined || whole.before === undefined
				? before
				: { ...before, whole: whole.before },
	};
}

/**
 * The answer of the period asked and of its comparison period. Where the store narrows, the
 * comparison period of a grouped query reads only the groups the first answer keeps: the rest
 * are dropped from it anyway. Else both read every group, at once when they may.
 */
export async function periods(
	first: Pass,
	before: Pass | undefined,
): Promise<[Answered, Answered | undefined]> {
	if (before === undefined) return [await answered(first), undefined];
	if (before.reads.narrows !== true)
		return both(
			first.concurrent === true && before.reads.paired !== true,
			() => answered(first),
			() => answered(before),
		);
	const main = await answered(first);
	const within = main.groups === undefined ? {} : { within: main.groups };
	return [main, await answered({ ...before, ...within })];
}
