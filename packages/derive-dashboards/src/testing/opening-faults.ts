import { canonical } from "@derive-to/dashboards-core";
import type { Statement } from "./statement-log";

/** What one opening of a dashboard cost, from its first request to its last line. */
export type OpeningCost = {
	tiles: number;
	requests: number;
	/** What each tile was refused with, or that it had no rows; none where all were answered. */
	unanswered: readonly string[];
	/** What each request sent the database, in order. */
	statements: readonly (readonly Statement[])[];
};

/** What starts and ends a read, or says how it is run. It is as many for each read, not a question. */
const FRAME =
	/^\s*(?:begin|start transaction|commit|rollback|savepoint|release|set|select\s+(?:set_config|current_setting))\b/iu;
/** What the kit writes for each tile on purpose, when a host turns it on (`queryLog`). */
const LOGGED = /\bdd_query_log\b/u;

const isQuestion = ({ text }: Statement) => !FRAME.test(text) && !LOGGED.test(text);
const keyOf = ({ text, values }: Statement) => canonical([text, values.map(String)]);
const short = (text: string) => text.replaceAll(/\s+/gu, " ").trim().slice(0, 160);

const askedBy = (by: Statement["by"], cost: OpeningCost) =>
	cost.statements.flat().filter((each) => each.by === by && isQuestion(each));

/** The questions and chart reads of an opening, as a snapshot keeps them. */
export const countsOf = (cost: OpeningCost) => ({
	requests: cost.requests,
	questions: askedBy("ask", cost).length,
	charts: askedBy("chart", cost).length,
});

/** The statements in `each` more than once, with how often. */
function repeated(each: readonly Statement[]): string[] {
	const counts = new Map<string, { text: string; times: number }>();
	for (const statement of each) {
		const key = keyOf(statement);
		counts.set(key, { text: statement.text, times: (counts.get(key)?.times ?? 0) + 1 });
	}
	return [...counts.values()]
		.filter(({ times }) => times > 1)
		.map(({ text, times }) => `${String(times)} times: ${short(text)}`);
}

/** The questions of a large dashboard that a small one asks fewer of, by their text. */
function grown(small: OpeningCost, large: OpeningCost): string[] {
	const timesOf = (cost: OpeningCost) => {
		const times = new Map<string, number>();
		for (const { text } of askedBy("ask", cost)) times.set(text, (times.get(text) ?? 0) + 1);
		return times;
	};
	const before = timesOf(small);
	return [...timesOf(large)]
		.filter(([text, times]) => times > (before.get(text) ?? 0))
		.map(
			([text, times]) => `${String(times)} for ${String(before.get(text) ?? 0)}: ${short(text)}`,
		);
}

/**
 * What is wrong with how a server opens a dashboard, in words; none when it is right. The work
 * around the data must not grow with the tiles, and each chart's data must be read once: a
 * large dashboard asks what a small one of the same sources asks.
 */
export function openingFaults(small: OpeningCost, large: OpeningCost): string[] {
	const [few, many] = [countsOf(small), countsOf(large)];
	const sizes = `${String(large.tiles)} tiles, and for ${String(small.tiles)}`;
	const faults: string[] = [];
	if (few.questions === 0)
		faults.push(
			"Nothing but the charts' data was heard. Put `log.asks` around every other `run`: the store's, and those your own rules read by.",
		);
	for (const cost of [small, large]) {
		faults.push(...cost.unanswered);
		if (askedBy("chart", cost).length === 0)
			faults.push("No chart read was heard. Put `log.charts` around the connection's `run`.");
		faults.push(
			...repeated(askedBy("chart", cost)).map((what) => `The same chart read, ${what}`),
			...cost.statements.flatMap((each) =>
				repeated(each.filter((one) => one.by === "ask" && isQuestion(one))).map(
					(what) => `The same question in one request, ${what}`,
				),
			),
		);
	}
	if (many.requests !== few.requests)
		faults.push(`${String(many.requests)} requests for ${sizes}: ${String(few.requests)}.`);
	if (many.questions !== few.questions)
		faults.push(
			`${String(many.questions)} questions besides the charts' data for ${sizes}: ${String(few.questions)}. Load each once per request (\`perRequest\`).`,
			...grown(small, large).map((what) => `More with more tiles, ${what}`),
		);
	return faults;
}
