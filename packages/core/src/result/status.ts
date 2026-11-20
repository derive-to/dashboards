import type { Issue } from "../types/primitives";
import type { Unread } from "../value/stored";
import type { Result } from "./types";

/** One warning per column whose stored values did not read, naming the column and the count. */
export function unreadWarnings(unread: readonly Unread[] | undefined): Issue[] {
	return (unread ?? []).map((u) => ({
		code: "VALUE_UNREAD",
		message: `${u.count} ${u.count === 1 ? "value" : "values"} of "${u.source}.${u.column}" did not read as its storage; ${u.count === 1 ? "its row is" : "their rows are"} left out.`,
		path: [u.source, u.column],
	}));
}

/**
 * An answer's status: `truncated` when cut at the row cap, else `partial` when stored values
 * were left out because they did not read, else `complete`.
 */
export function answerStatus(answer: {
	truncated?: true;
	unread?: readonly Unread[];
}): Result["status"] {
	if (answer.truncated === true) return "truncated";
	return (answer.unread ?? []).length > 0 ? "partial" : "complete";
}
