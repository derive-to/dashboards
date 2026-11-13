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
import type { Cell } from "../query/types";
import type { ReadSession } from "../types/source";
import { startBase } from "./context";
import type { Dialect } from "./dialect";
import { postgres } from "./postgres";
import type { Reader } from "./reader";
import { runPlain } from "./run";
import { sqlReader } from "./sql-reader";
import type { EngineInput, Ran } from "./types";

/** Each limited dimension's kept values, ranked in turn: a session runs one statement at a time. */
async function keptValues(
	query: EngineInput["query"],
	run: (q: EngineInput["query"]) => Promise<Ran>,
): Promise<{ kept: Kept; truncated: boolean }> {
	const kept = new Map<number, readonly Cell[]>();
	let truncated = false;
	for (const i of limitedDimensions(query)) {
		// oxlint-disable-next-line no-await-in-loop -- one session, one statement at a time
		const ranked = await run(rankQuery(query, i));
		kept.set(
			i,
			ranked.answer.rows.map((row) => row[0] ?? null),
		);
		truncated ||= ranked.answer.truncated === true;
	}
	return { kept, truncated };
}

/** Answers a query on a SQL database through one session: `readQuery` with the SQL reader. */
export function runQuery(
	input: EngineInput,
	session: ReadSession,
	dialect: Dialect = postgres,
): Promise<Ran> {
	return readQuery(input, sqlReader(session, dialect));
}

/**
 * Answers a query through a reader with the answer the oracle gives on the same rows. A
 * dimension with a limit of its own runs as the queries `query/segments` defines.
 */
export async function readQuery(input: EngineInput, reader: Reader): Promise<Ran> {
	if (!hasSegments(input.query)) return runPlain(input, reader);
	const { query } = input;
	const rank = (q: EngineInput["query"]) => runPlain({ ...input, query: q }, reader);
	const whole = uncutQuery(query);
	const run = (q: EngineInput["query"]) => runPlain({ ...input, query: q }, reader, whole);
	const sets = await startBase(input, reader).store.keptBySets?.(query);
	const { kept, truncated } = sets ?? (await keptValues(query, rank));
	const main = await run(keptQuery(query, kept));
	const folded = segmentOtherQuery(query, kept);
	const { now, before } = segmentOthers(
		query,
		folded === undefined ? undefined : (await run(folded)).answer,
	);
	const { compare } = main.answer;
	return {
		...main,
		answer: {
			...main.answer,
			...(truncated ? { truncated: true as const } : {}),
			...(now === undefined ? {} : { segmentOther: now }),
			...(compare === undefined || before === undefined
				? {}
				: { compare: { ...compare, segmentOther: before } }),
		},
	};
}
