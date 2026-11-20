import {
	hasSegments,
	type Kept,
	keptQuery,
	limitedDimensions,
	rankQuery,
	segmentCuts,
	segmentOtherQuery,
	segmentOthers,
	segmentSplit,
	uncutQuery,
} from "../query/segments";
import type { Cell } from "../query/types";
import type { ReadSession } from "../types/source";
import { startBase } from "./context";
import type { Dialect } from "./dialect";
import { postgres } from "./postgres";
import { each, type Reader } from "./reader";
import { runPlain } from "./run";
import { sqlReader } from "./sql-reader";
import type { EngineInput, Ran } from "./types";

type Query = EngineInput["query"];

/** Each limited dimension's kept values, each ranked alone. */
async function keptValues(
	query: Query,
	reader: Reader,
	run: (q: Query) => Promise<Ran>,
): Promise<{ kept: Kept; truncated: boolean }> {
	const indexes = limitedDimensions(query);
	const ranked = await each(reader.concurrent, indexes, (i) => run(rankQuery(query, i)));
	const kept = new Map<number, readonly Cell[]>(
		indexes.map((i, j) => [i, ranked[j]?.answer.rows.map((row) => row[0] ?? null) ?? []]),
	);
	return { kept, truncated: ranked.some((r) => r.answer.truncated === true) };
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
 * The reader for the kept query and Other's: one that reads both in one statement per level,
 * when the reader can and the query has no limit of its own (which would rank the two apart).
 */
function splitting(
	query: Query,
	kept: Kept,
	reader: Reader,
	queries: { main: Query; other: Query | undefined },
): Reader {
	const { main, other } = queries;
	const split = segmentSplit(query, kept);
	const own = query.limit !== undefined || query.other === true;
	if (other === undefined || split === undefined || own) return reader;
	return reader.split?.({ ...split, main, other }) ?? reader;
}

/**
 * Answers a query through a reader with the answer the oracle gives on the same rows. A
 * dimension with a limit of its own runs as the queries `query/segments` defines. Stored
 * values that do not read as their column's storage are left out and counted (`unread`).
 */
export async function readQuery(input: EngineInput, reader: Reader): Promise<Ran> {
	const ran = await readRows(input, reader);
	if (ran.answer.unreadable === true) return ran;
	const unread = await startBase(input, reader).store.unread(input.query);
	return unread.length === 0 ? ran : { ...ran, answer: { ...ran.answer, unread } };
}

async function readRows(input: EngineInput, reader: Reader): Promise<Ran> {
	if (!hasSegments(input.query)) return runPlain(input, reader);
	const { query } = input;
	const rank = (q: Query) => runPlain({ ...input, query: q }, reader);
	const sets = await startBase(input, reader).store.keptBySets?.(query);
	const { kept, truncated } = sets ?? (await keptValues(query, reader, rank));
	const main = keptQuery(query, kept);
	const other = segmentOtherQuery(query, kept);
	const r = splitting(query, kept, reader, { main, other });
	const whole = uncutQuery(query);
	const run = (q: Query) => runPlain({ ...input, query: q }, r, whole);
	const [ran, folded] = await each(
		r.concurrent,
		[main, ...(other === undefined ? [] : [other])],
		run,
	);
	if (ran === undefined) throw new TypeError("The kept query has no answer.");
	return { ...withSegmentOther(query, ran, folded, truncated), cuts: segmentCuts(query, kept) };
}

/** The kept query's answer with Other's rows, now and in the comparison period. */
function withSegmentOther(
	query: Query,
	main: Ran,
	folded: Ran | undefined,
	truncated: boolean,
): Ran {
	const { now, before } = segmentOthers(query, folded?.answer);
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
