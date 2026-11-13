import type { WireQuery } from "../query/types";
import type { ReadSession } from "../types/source";
import { spanOf } from "./checks";
import { readable, startBase } from "./context";
import type { Dialect } from "./dialect";
import type { Reader } from "./reader";
import { type RecordPage, recordLayout } from "./record-layout";
import { sqlReader } from "./sql-reader";
import type { EngineInput } from "./types";

/**
 * A page of the rows behind a query, ungrouped: the same tenant, policy, locks, required
 * filters, query filters and range as its answer, with the source's records columns. Ordered
 * by the records order, then the source's key, so pages never overlap or skip a row.
 */
export async function readRecords(
	input: EngineInput,
	page: { limit: number; offset: number },
	reader: Reader,
): Promise<RecordPage> {
	const { query, model } = input;
	const { columns, order, key } = recordLayout(model, query.source);
	if (columns.length === 0) return { columns: [], rows: [] };
	const base = startBase(input, reader);
	if (!readable(base.plan, query.source)) return { columns: columns.map((c) => c.id), rows: [] };
	const shaped: WireQuery = {
		...query,
		dimensions: columns.map((c, i) => ({ id: `d${i + 1}` as const, member: c.id })),
	};
	const span = spanOf(input, shaped);
	const raw = await base.store.records({ query: shaped, span, order, key, page });
	return {
		columns: columns.map((c) => c.id),
		rows: raw.slice(0, page.limit),
		...(raw.length > page.limit ? { next: page.offset + page.limit } : {}),
	};
}

/** A page of records from a SQL database through one session: `readRecords` with the SQL reader. */
export function runRecords(
	input: EngineInput,
	page: { limit: number; offset: number },
	session: ReadSession,
	dialect: Dialect,
): Promise<RecordPage> {
	return readRecords(input, page, sqlReader(session, dialect));
}

export type { RecordPage };
