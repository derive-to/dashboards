import type { Answer } from "../engine/types";
import type { Calendar, ResolvedRange, WireQuery } from "../query/types";
import { markedRows } from "./marks";
import { answerStatus } from "./status";
import { withTime } from "./time-axis";
import type { Result, ResultColumn } from "./types";
import { markedWhole } from "./whole";

/** A whole as the answer carries it (`Result.whole`), marked as its rows are; none when absent. */
function wholeOf(query: WireQuery, whole: Answer["whole"]): Pick<Result, "whole"> {
	const rows = markedWhole(query, whole);
	return rows === undefined ? {} : { whole: { rows } };
}

/**
 * The one owner of a result's rows from an engine's answer: marked, timed over the range they
 * were read for, with the comparison period's and the whole's, and its status. The server shapes
 * every answer so, and a client a local one, from the same columns (`resultColumns`).
 */
export function shapeAnswer(a: {
	query: WireQuery;
	columns: readonly ResultColumn[];
	answer: Answer;
	range: ResolvedRange | undefined;
	calendar: Calendar;
}): Pick<Result, "rows" | "time" | "whole" | "compare" | "status"> {
	const { query, columns, calendar } = a;
	const { truncated: _t, unreadable: _u, compare, unread: _r, whole, ...levels } = a.answer;
	const timed = (rows: Result["rows"], range: ResolvedRange | undefined) =>
		withTime(columns, rows, { range, calendar });
	return {
		...timed(markedRows(query, levels), a.range),
		...wholeOf(query, whole),
		...(compare === undefined
			? {}
			: {
					compare: {
						...timed(markedRows(query, compare), compare.range),
						range: compare.range,
						...wholeOf(query, compare.whole),
					},
				}),
		status: answerStatus(a.answer),
	};
}
