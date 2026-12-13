import { answersWhole, withoutGrain } from "../query/fold";
import type { Cell } from "../query/types";
import { readsPrevious } from "../result/calc";
import { comparisonQuery } from "../time/compare";
import { formatTextTime } from "../time/instant";
import { canonical } from "../value/canonical";
import { type Base, passFor, readable, startBase } from "./context";
import { type Answered, answered } from "./levels";
import { both, type Pass, type Reader } from "./reader";
import type { Answer, EngineInput, Ran, Whole } from "./types";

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
	const before = second === undefined ? undefined : passFor(base, second.query, second.span);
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
 * A pass of the query without its grain (`withoutGrain`), over the same span, through the same
 * base: the same access plan, store and session, so `assertPlan` checks each of its statements
 * as it does the query's own. Its totals read the uncut query without its grain, as the
 * query's own read the uncut query.
 */
function folded(base: Base, pass: Pass): Pass {
	const own = passFor(base, withoutGrain(pass.query), pass.span);
	return pass.whole === undefined
		? own
		: { ...own, whole: passFor(base, withoutGrain(pass.whole.query), pass.whole.span) };
}

/** An answer and its comparison period's, as one period each read them. */
type Periods = { now: Answer; before: Answer | undefined };

const periodsOf = ([now, before]: [Answered, Answered | undefined]): Periods => ({
	now: now.answer,
	before: before?.answer,
});

/** Rows cut to the groups `kept` has, by their dimension cells after `offset`. */
function cutTo(rows: Cell[][], kept: readonly Cell[][], offset: number, width: number): Cell[][] {
	const dimsOf = (row: readonly Cell[]) => canonical(row.slice(offset, offset + width));
	const keys = new Set(kept.map((row) => dimsOf(row)));
	return rows.filter((row) => keys.has(dimsOf(row)));
}

/** A fold's answer as the whole of another: its rows, Other and totals; a cut says the answer is cut. */
function wholeOf(answer: Answer, fold: Answer | undefined): Answer {
	if (fold === undefined) return answer;
	const { rows, other, totals, truncated } = fold;
	return {
		...answer,
		whole: {
			rows,
			...(other === undefined ? {} : { other }),
			...(totals === undefined ? {} : { totals }),
		},
		...(truncated === true ? { truncated } : {}),
	};
}

/**
 * The answer with its comparison period's rows cut to its groups and, with the fold, its whole
 * and its comparison's whole cut to the whole's groups.
 */
function joined(
	query: EngineInput["query"],
	own: Periods,
	fold: Periods | undefined,
	range: { from: string; to: string } | undefined,
): Answer {
	const main = wholeOf(own.now, fold?.now);
	if (own.before === undefined || range === undefined) return main;
	const offset = query.time?.grain === undefined ? 0 : 1;
	const width = (query.dimensions ?? []).length;
	const then = fold && wholeBefore(fold, width);
	return {
		...main,
		compare: {
			...cutPeriod(own.before, own.now, offset, width),
			range,
			...(then === undefined ? {} : { whole: then }),
		},
	};
}

/** A comparison period's rows cut to the groups `now` has, and its totals. */
function cutPeriod(before: Answer, now: Answer, offset: number, width: number) {
	const rows = cutTo(before.rows, now.rows, offset, width);
	return before.totals === undefined ? { rows } : { rows, totals: before.totals };
}

/** The comparison's whole: its rows cut to the groups the main whole has, and its totals. */
const wholeBefore = (fold: Periods, width: number): Omit<Whole, "other"> | undefined =>
	fold.before && cutPeriod(fold.before, fold.now, 0, width);

/**
 * `whole`: the query whose rows the totals and `total` refs read, when not `input.query`
 * (the uncut query, for a query whose dimensions have cuts). With `time.whole`, the query
 * without its grain is read after it in the same session, and so is its comparison period.
 * Those reads are separate statements: the engine already reads each kept group over the whole
 * range to rank it and, for a calc that reads the total, the whole itself, but this answer does
 * not reuse them yet (a known gap: one or two more statements per answer that asks for its whole).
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
	const own = periodsOf(await periods(first, before));
	const fold = answersWhole(input.query)
		? periodsOf(await periods(folded(base, first), before && folded(base, before)))
		: undefined;
	return {
		answer: joined(input.query, own, fold, second?.range),
		sources: base.store.sources(),
		...(first.span === undefined
			? {}
			: { range: { from: formatTextTime(first.span.from), to: formatTextTime(first.span.to) } }),
	};
}
