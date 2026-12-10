import type { Issue } from "../types/primitives";
import type { Unread } from "../value/stored";
import type { Result } from "./types";

/** One warning per column whose stored values did not read, naming the column and the count. */
export function unreadWarnings(unread: readonly Unread[] | undefined): Issue[] {
	return (unread ?? []).map((u) => ({
		code: "VALUE_UNREAD",
		message: `${u.count} ${u.count === 1 ? "value" : "values"} of "${u.source}.${u.column}" did not read as its storage and ${u.count === 1 ? "is" : "are"} read as no value.`,
		path: [u.source, u.column],
	}));
}

/**
 * An answer's warnings, the one owner for the server's and a local answer's: cut at the row cap
 * (`ROW_CAP`, with the cap), and one for each column whose stored values did not read.
 */
export function answerWarnings(
	answer: { truncated?: true; unread?: readonly Unread[] },
	maxRows: number,
): Issue[] {
	const cut: Issue[] =
		answer.truncated === true
			? [{ code: "ROW_CAP", message: `The answer was cut at ${maxRows} rows.`, path: [] }]
			: [];
	return [...cut, ...unreadWarnings(answer.unread)];
}

/** How many rows an answer returned, as a receipt counts them: its rows, and its whole's. */
export const rowsReturned = (answer: {
	rows: readonly unknown[];
	whole?: { rows: readonly unknown[] } | undefined;
}): number => answer.rows.length + (answer.whole?.rows.length ?? 0);

/**
 * An answer's status: `truncated` when cut at the row cap, else `partial` when stored values
 * did not read and were read as no value, else `complete`.
 */
export function answerStatus(answer: {
	truncated?: true;
	unread?: readonly Unread[];
}): Result["status"] {
	if (answer.truncated === true) return "truncated";
	return (answer.unread ?? []).length > 0 ? "partial" : "complete";
}
