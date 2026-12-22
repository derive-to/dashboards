import {
	type RecordsResponse,
	recordColumns,
	recordDimensions,
	recordOrder,
} from "@derive-to/dashboards-core";
import type { RecordShape } from "@derive-to/dashboards-core/engine";
import {
	admitReader,
	checkSensitiveMembers,
	fieldsRead,
	keyMembers,
	keyOwners,
	type Reads,
	readsOf,
} from "./authorize";
import { openCursor, sealCursor } from "./cursor-seal";
import { bind, type Execution, reading } from "./execute";

export type Page = { limit: number; after?: string; shape?: RecordShape };

/**
 * What a page of rows shows and is ordered by, beside what its query reads: the columns (the
 * caller's, else the source's record columns) and the order (the caller's, else the source's
 * own), as the engine lays a page out, read as a query grouped by them would be: each by the id
 * its own source declares it under, with the name a field is shown as and what a `ref` reads
 * through its join. A place that says beforehand whether these rows open reads the same fields
 * the same way (`keptFromFields`).
 */
function pageReads(x: Execution, shape: RecordShape | undefined): Reads {
	const { model } = x.rt.options;
	const { source } = x.query;
	const columns = shape?.columns ?? recordDimensions(model, source);
	const order = (shape?.order ?? recordOrder(model, source)).map(([name]) => name);
	const fields = [...new Set([...columns, ...order])].map((name) => `${source}.${name}`);
	return readsOf(x.rt.options, fieldsRead(source, fields));
}

/**
 * A page of rows is read under the same two rules as an answer (`bind`), for its columns and
 * its order too: a row's place must not say what the person reading may not read. The source's
 * key breaks every tie and so orders the rows as well: whoever the sensitive rule keeps from a
 * key column, however it was marked, or from a member that shows it, is kept from the rows, and
 * where the host asks on every read, so is whoever it refuses a member that shows the key.
 */
async function admitPage(x: Execution, shape: RecordShape | undefined): Promise<void> {
	const { options } = x.rt;
	const { source } = x.query;
	const reads = pageReads(x, shape);
	const key = keyMembers(options, source);
	checkSensitiveMembers(options, x.principal, [
		...reads.members,
		...key,
		...keyOwners(options, source),
	]);
	await admitReader(options, x.principal, {
		sources: reads.sources,
		members: [...reads.members, ...key],
		asked: x.asked,
	});
}

/**
 * A page of rows, its cursor sealed to the viewer's tenant and to everything that decides which
 * rows come next: the query (a drill's filters in it), the columns and order read, the lock and
 * required filters, and who asks (`by`), so a cursor never continues another population.
 */
export async function readPage(x: Execution, page: Page & { by?: string }) {
	const bound = await bind(x);
	await admitPage(x, page.shape);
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
	const { value } = await reading(x, page.limit, (engine) =>
		engine.records(bound.input, { limit: page.limit, ...after, ...shape }),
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
	const { keys: _keys, can: _can, truncated: _truncated, ...records } = await readPage(x, page);
	return records;
}
