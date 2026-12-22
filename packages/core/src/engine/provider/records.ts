// The rows behind an answer, from a host's own query engine: the records view of a tile, and
// a drill's items. The host pages with a cursor of its own; the library lays the page out as
// its own engine's.

import { answerInvalid, EngineError } from "../../error/refusal";
import type { Cell } from "../../query/types";
import { formatTextTime, parseTextTime } from "../../time/instant";
import { planAccess } from "../access";
import { check, spanOf } from "../checks";
import { readable } from "../context";
import { tenantOf } from "../custom/ask";
import { plainOf } from "../custom/cells";
import type { HostRows, ReadContext } from "../custom/request";
import { type RecordPage, type RecordShape, recordLayout } from "../record-layout";
import type { EngineInput } from "../types";
import type { ProviderRecords, ProviderRecordsRead, QueryProvider } from "./request";
import { failsAlone } from "./run";

/** A record's cell: a time column an instant as text time, anything else as given. */
function cellOf(member: string, time: boolean, cell: HostRows[number][number]): Cell {
	const value = plainOf(cell);
	if (!time || value === null) return value;
	const instant = typeof value === "string" ? parseTextTime(value) : undefined;
	if (instant === undefined)
		throw answerInvalid(
			member,
			`the provider answered ${JSON.stringify(value)} where a time was expected.`,
		);
	return formatTextTime(instant);
}

type Page = { limit: number; after?: string; shape?: RecordShape };

/** The request for one page: the query's own scope, the columns and order the layout names. */
function recordsRead(
	input: EngineInput,
	page: Page,
	layout: { columns: readonly string[]; order: ProviderRecordsRead["order"] },
): ProviderRecordsRead {
	const { query } = input;
	const span = spanOf(input, query);
	const range = span && { from: formatTextTime(span.from), to: formatTextTime(span.to) };
	return {
		source: query.source,
		tenant: tenantOf({ input }),
		principal: input.principal,
		calendar: input.calendar,
		query,
		...(range === undefined ? {} : { range }),
		lock: input.locks ?? [],
		required: input.required ?? [],
		columns: layout.columns,
		order: layout.order,
		limit: page.limit,
		...(page.after === undefined ? {} : { after: page.after }),
		...(page.shape?.search === undefined ? {} : { search: page.shape.search }),
		...(page.shape?.measure === undefined ? {} : { measure: page.shape.measure }),
	};
}

/** The provider's page, checked: an array of rows, each one cell per column. */
function checkedRows(answered: ProviderRecords, source: string, width: number): HostRows {
	const rows: unknown = answered?.rows;
	const ok = Array.isArray(rows) && rows.every((row) => Array.isArray(row) && row.length === width);
	if (!ok)
		throw new EngineError(
			"ANSWER_INVALID",
			`The provider answered a records read of "${source}" with a row that does not have ${width} cells, one per column asked for.`,
		);
	return answered.rows;
}

/** What a page says beside its rows: their keys, where it goes on, what the list can be asked. */
const beside = ({ keys, next, can, truncated }: ProviderRecords, limit: number) => ({
	...(keys === undefined ? {} : { keys: keys.slice(0, limit).map((k) => [...k]) }),
	...(next === undefined ? {} : { next }),
	...(can === undefined ? {} : { can }),
	...(truncated === true ? { truncated: true as const } : {}),
});

/**
 * A page of the rows behind `input.query`, read through the host's provider: one call, the
 * columns the model's records rule (or the caller's shape) names, in its order. Refused when
 * the provider serves no rows.
 */
export async function provideRecords(
	input: EngineInput,
	page: Page,
	provider: QueryProvider,
	context: ReadContext,
): Promise<RecordPage> {
	check(input);
	const { query, model, principal } = input;
	const read = provider.records;
	if (read === undefined)
		throw new EngineError(
			"RECORDS_UNAVAILABLE",
			`The provider of "${query.source}" does not serve the rows behind its answers.`,
		);
	const layout = recordLayout(model, query.source, page.shape);
	const ids = layout.columns.map((c) => c.id);
	const access = { model, principal, locks: input.locks ?? [], required: input.required ?? [] };
	if (ids.length === 0 || !readable(planAccess(access, query.source), query.source))
		return { columns: ids, rows: [] };
	const order = layout.order.map(([name, dir]) => ({ member: `${query.source}.${name}`, dir }));
	const answered = await failsAlone(query.source, context, () =>
		read(recordsRead(input, page, { columns: ids, order }), context),
	);
	const timed = layout.columns.map((c) => c.dim.kind === "time");
	const rows = checkedRows(answered, query.source, ids.length)
		.slice(0, page.limit)
		.map((row) => row.map((cell, i) => cellOf(ids[i] ?? "", timed[i] === true, cell)));
	return { columns: ids, rows, ...beside(answered, page.limit) };
}
