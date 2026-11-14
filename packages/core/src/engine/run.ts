import type { Cell } from "../query/types";
import { readsPrevious } from "../result/calc";
import { comparisonQuery } from "../time/compare";
import { formatTextTime } from "../time/instant";
import { canonical } from "../value/canonical";
import { type Base, passFor, readable, startBase } from "./context";
import { type Answered, answered } from "./levels";
import { both, type Pass, type Reader } from "./reader";
import type { Answer, EngineInput, Ran } from "./types";

export type { Answer, EngineInput, Ran };

/**
 * Answers a query on a database with the answer the oracle gives on the same rows. Every
 * source is read through one relation carrying its tenant, policy, where, locks and required
 * filters, and `assertPlan` checks the plan against an independent binding before each statement.
 * A query whose dimensions have no limit of their own; `runQuery` runs the rest.
 */
/** The query's pass and its comparison period's, which the first reads when a calc changes. */
function passes(base: Base, input: EngineInput) {
	const plain = passFor(base, input.query);
	const second =
		plain.span === undefined ? undefined : comparisonQuery(input.query, plain.span, input.calendar);
	const before = second === undefined ? undefined : passFor(base, second.query);
	const reads = before !== undefined && readsPrevious(input.query);
	return { first: reads ? { ...plain, previous: before } : plain, second, before };
}

/** Each pass reads its totals from the matching pass of `whole`, when there is one. */
function withWhole(own: ReturnType<typeof passes>, whole: ReturnType<typeof passes> | undefined) {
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
async function periods(
	first: Pass,
	before: Pass | undefined,
): Promise<[Answered, Answered | undefined]> {
	if (before === undefined) return [await answered(first), undefined];
	if (before.reads.narrows !== true)
		return both(
			first.concurrent,
			() => answered(first),
			() => answered(before),
		);
	const main = await answered(first);
	const within = main.groups === undefined ? {} : { within: main.groups };
	return [main, await answered({ ...before, ...within })];
}

/**
 * `whole`: the query whose rows the totals and `total` refs read, when not `input.query`
 * (the uncut query, for a query whose dimensions have cuts).
 */
export async function runPlain(
	input: EngineInput,
	reader: Reader,
	whole?: EngineInput["query"],
): Promise<Ran> {
	const base = startBase(input, reader);
	if (!readable(base.plan, input.query.source))
		return { answer: { rows: [], unreadable: true }, sources: [input.query.source] };
	const { first, second, before } = withWhole(
		passes(base, input),
		whole === undefined ? undefined : passes(base, { ...input, query: whole }),
	);
	const [{ answer: main }, earlier] = await periods(first, before);
	const previous = earlier?.answer;
	const ran = (a: Answer): Ran => ({
		answer: a,
		sources: base.store.sources(),
		...(first.span === undefined
			? {}
			: { range: { from: formatTextTime(first.span.from), to: formatTextTime(first.span.to) } }),
	});
	if (second === undefined || previous === undefined) return ran(main);
	const offset = input.query.time?.grain === undefined ? 0 : 1;
	const width = (input.query.dimensions ?? []).length;
	const dimsOf = (row: readonly Cell[]) => canonical(row.slice(offset, offset + width));
	const keys = new Set(main.rows.map((row) => dimsOf(row)));
	const totals = previous.totals === undefined ? {} : { totals: previous.totals };
	return ran({
		...main,
		compare: {
			rows: previous.rows.filter((row) => keys.has(dimsOf(row))),
			...totals,
			range: second.range,
		},
	});
}
