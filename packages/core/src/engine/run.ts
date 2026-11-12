import type { Cell } from "../query/types";
import { readsPrevious } from "../result/calc";
import { comparisonQuery } from "../time/compare";
import { formatTextTime } from "../time/instant";
import type { ReadSession } from "../types/source";
import { canonical } from "../value/canonical";
import { type Base, passFor, readable, startBase } from "./context";
import type { Dialect } from "./dialect";
import { answer } from "./levels";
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
 * `whole`: the query whose rows the totals and `total` refs read, when not `input.query`
 * (the uncut query, for a query whose dimensions have cuts).
 */
export async function runPlain(
	input: EngineInput,
	session: ReadSession,
	dialect: Dialect,
	whole?: EngineInput["query"],
): Promise<Ran> {
	const base = startBase(input, session, dialect);
	if (!readable(base.b.plan, input.query.source))
		return { answer: { rows: [], unreadable: true }, sources: [input.query.source] };
	const { first, second, before } = withWhole(
		passes(base, input),
		whole === undefined ? undefined : passes(base, { ...input, query: whole }),
	);
	const main = await answer(first);
	const ran = (a: Answer): Ran => ({
		answer: a,
		sources: [...base.b.relations.keys()].toSorted(),
		...(first.span === undefined
			? {}
			: { range: { from: formatTextTime(first.span.from), to: formatTextTime(first.span.to) } }),
	});
	if (second === undefined || before === undefined) return ran(main);
	const previous = await answer(before);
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
