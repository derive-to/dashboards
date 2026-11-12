import {
	hasSegments,
	type Kept,
	keptQuery,
	limitedDimensions,
	rankQuery,
	segmentOtherQuery,
	segmentOtherRow,
	uncutQuery,
} from "../query/segments";
import type { OracleInput } from "./data";
import { evaluatePlain, type OracleResult } from "./evaluate";
import { unreadable } from "./facts";

/**
 * The reference answer to a query over plain rows. Every engine must give the same answer.
 * A dimension with a limit of its own runs as the queries `query/segments` defines.
 */
export function evaluate(input: OracleInput): OracleResult {
	if (!hasSegments(input.query) || unreadable(input)) return evaluatePlain(input);
	const { query } = input;
	const kept: Kept = new Map(
		limitedDimensions(query).map((i) => [
			i,
			evaluatePlain({ ...input, query: rankQuery(query, i) }).rows.map((row) => row[0] ?? null),
		]),
	);
	const whole = uncutQuery(query);
	const main = evaluatePlain({ ...input, query: keptQuery(query, kept) }, whole);
	const folded = segmentOtherQuery(query, kept);
	if (folded === undefined) return main;
	const rows = evaluatePlain({ ...input, query: folded }, whole).rows;
	return rows.length === 0
		? main
		: { ...main, segmentOther: rows.map((row) => segmentOtherRow(query, row)) };
}
