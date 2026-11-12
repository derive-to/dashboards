import type { Cell } from "../query/types";
import { comparisonQuery } from "../time/compare";
import type { ReadSession } from "../types/source";
import { canonical } from "../value/canonical";
import { passFor, readable, startBase } from "./context";
import type { Dialect } from "./dialect";
import { answer } from "./levels";
import { postgres } from "./postgres";
import type { Answer, EngineInput } from "./types";

export type { Answer, EngineInput };
/**
 * Answers a query on a database with the answer the oracle gives on the same rows. Every
 * source is read through one relation carrying its tenant, policy, where, locks and required
 * filters, and `assertPlan` checks the plan against an independent binding before each statement.
 */
export async function runQuery(
	input: EngineInput,
	session: ReadSession,
	dialect: Dialect = postgres,
): Promise<Answer> {
	const base = startBase(input, session, dialect);
	if (!readable(base.b.plan, input.query.source)) return { rows: [], unreadable: true };
	const first = passFor(base, input.query);
	const main = await answer(first);
	const second =
		first.span === undefined ? undefined : comparisonQuery(input.query, first.span, input.calendar);
	if (second === undefined) return main;
	const previous = await answer(passFor(base, second.query));
	const offset = input.query.time?.grain === undefined ? 0 : 1;
	const width = (input.query.dimensions ?? []).length;
	const dimsOf = (row: readonly Cell[]) => canonical(row.slice(offset, offset + width));
	const keys = new Set(main.rows.map((row) => dimsOf(row)));
	const totals = previous.totals === undefined ? {} : { totals: previous.totals };
	return {
		...main,
		compare: {
			rows: previous.rows.filter((row) => keys.has(dimsOf(row))),
			...totals,
			range: second.range,
		},
	};
}
