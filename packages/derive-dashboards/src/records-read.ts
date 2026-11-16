import { type RecordsResponse, recordColumns } from "@derive-to/dashboards-core";
import { type RecordShape, readRecords } from "@derive-to/dashboards-core/engine";
import { openCursor, sealCursor } from "./cursor-seal";
import { bind, type Execution, reading } from "./execute";

export type Page = { limit: number; after?: string; shape?: RecordShape };

/**
 * A page of rows, its cursor sealed to the viewer's tenant and to everything that decides which
 * rows come next: the query (a drill's filters in it), the columns and order read, the lock and
 * required filters, and who asks (`by`), so a cursor never continues another population.
 */
export async function readPage(x: Execution, page: Page & { by?: string }) {
	const bound = bind(x);
	const key = await x.rt.cursorKey;
	const on = {
		query: bound.input.query,
		shape: page.shape ?? null,
		lock: bound.lock,
		required: bound.required,
		by: page.by ?? null,
	};
	const at = { principal: x.principal, on };
	const after = page.after === undefined ? {} : { after: await openCursor(key, page.after, at) };
	const shape = page.shape === undefined ? {} : { shape: page.shape };
	const { value } = await reading(x, page.limit, (reader) =>
		readRecords(bound.input, { limit: page.limit, ...after, ...shape }, reader),
	);
	const next = value.next === undefined ? {} : { next: await sealCursor(key, value.next, at) };
	return {
		...value,
		...next,
		columns: recordColumns(x.rt.options.model, x.query.source, value.columns),
	};
}

/** A page of the rows behind a query, under the same access, filters and range as its answer. */
export async function executeRecords(x: Execution, page: Page): Promise<RecordsResponse> {
	const { keys: _keys, ...records } = await readPage(x, page);
	return records;
}
