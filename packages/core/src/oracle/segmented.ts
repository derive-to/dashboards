import {
	hasSegments,
	type Kept,
	keptQuery,
	limitedDimensions,
	rankQuery,
	segmentOtherQuery,
	segmentOthers,
	uncutQuery,
} from "../query/segments";
import type { OracleInput } from "./data";
import { evaluatePlain, type OracleResult } from "./evaluate";
import { unreadable } from "./facts";
import { checkInput } from "./request";
import { unreadOf } from "./unread";

/**
 * The reference answer to a query over plain rows. Every engine must give the same answer.
 * A dimension with a limit of its own runs as the queries `query/segments` defines. Stored
 * values that do not read are left out and counted (`unread`). A query `/query/run` would
 * refuse is refused the same way, as QUERY_INVALID.
 */
export function evaluate(input: OracleInput): OracleResult {
	checkInput(input);
	const result = evaluateRows(input);
	if (result.unreadable === true) return result;
	const unread = unreadOf(input);
	return unread.length === 0 ? result : { ...result, unread };
}

function evaluateRows(input: OracleInput): OracleResult {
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
	const { now, before } = segmentOthers(
		query,
		folded && evaluatePlain({ ...input, query: folded }, whole),
	);
	return {
		...main,
		...(now === undefined ? {} : { segmentOther: now }),
		...(main.compare === undefined || before === undefined
			? {}
			: { compare: { ...main.compare, segmentOther: before } }),
	};
}
