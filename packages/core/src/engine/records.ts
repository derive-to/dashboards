import type { WireQuery } from "../query/types";
import { spanOf } from "./checks";
import { readable, startBase } from "./context";
import { decodeCursor, encodeCursor } from "./cursor";
import type { Reader } from "./reader";
import { type ListCan, type RecordPage, type RecordShape, recordLayout } from "./record-layout";
import type { EngineInput } from "./types";

/**
 * A page of the rows behind a query, ungrouped: the same tenant, policy, locks, required
 * filters, query filters and range as its answer, with the source's records columns. Ordered
 * by the records order, then the source's key, so pages never overlap or skip a row: each
 * starts after the last row of the page before (`after`, the `next` that page gave).
 */
export async function readRecords(
	input: EngineInput,
	page: { limit: number; after?: string; shape?: RecordShape },
	reader: Reader,
): Promise<RecordPage> {
	const { query, model } = input;
	const { columns, order, key } = recordLayout(model, query.source, page.shape);
	if (columns.length === 0) return { columns: [], rows: [] };
	const base = startBase(input, reader);
	if (!readable(base.plan, query.source)) return { columns: columns.map((c) => c.id), rows: [] };
	const shaped: WireQuery = {
		...query,
		dimensions: columns.map((c, i) => ({ id: `d${i + 1}` as const, member: c.id })),
	};
	const span = spanOf(input, shaped);
	const after =
		page.after === undefined ? {} : { after: decodeCursor(page.after, order.length + key.length) };
	const { limit } = page;
	const read = await base.store.records({
		query: shaped,
		span,
		order,
		key,
		page: { limit, ...after },
	});
	const last = read.at[limit - 1];
	return {
		columns: columns.map((c) => c.id),
		rows: read.rows.slice(0, limit),
		keys: read.at.slice(0, limit).map((at) => at.slice(order.length)),
		// The keyset order takes any column, either way, its empty values last.
		can: { sort: columns.map((c) => ({ member: c.id, dirs: ["asc", "desc"] as const })) },
		...(read.rows.length > limit && last !== undefined ? { next: encodeCursor(last) } : {}),
	};
}

export type { ListCan, RecordPage, RecordShape };
