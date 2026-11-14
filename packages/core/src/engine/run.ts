import type { Cell } from "../query/types";
import { formatTextTime } from "../time/instant";
import { canonical } from "../value/canonical";
import { readable, startBase } from "./context";
import { passes, periods, withWhole } from "./periods";
import type { Reader } from "./reader";
import type { Answer, EngineInput, Ran } from "./types";

export type { Answer, EngineInput, Ran };

/**
 * Answers a query on a database with the answer the oracle gives on the same rows. Every
 * source is read through one relation carrying its tenant, policy, where, locks and required
 * filters, and `assertPlan` checks the plan against an independent binding before each statement.
 * A query whose dimensions have no limit of their own; `runQuery` runs the rest.
 *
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
