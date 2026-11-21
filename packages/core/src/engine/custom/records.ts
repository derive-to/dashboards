import { answerInvalid, EngineError } from "../../error/refusal";
import type { Cell } from "../../query/types";
import { formatTextTime, parseTextTime } from "../../time/instant";
import type { RecordRows, RecordsAsk } from "../reader";
import { type Asking, checked, listed, tenantOf } from "./ask";
import { decodedFrom, inColumn, plainOf } from "./cells";
import { fieldOf, sourceOf } from "./fields";
import type { HostCell, ReadField, RecordsRead } from "./request";
import { seen } from "./seen";
import { factWhere } from "./where";

/** A record's cell: a time column is an instant, as text time; anything else as given. */
function cellOf(field: ReadField, cell: HostCell | undefined): Cell {
	const value = plainOf(cell);
	if (field.value.kind !== "time" || value === null) return value;
	const instant = typeof value === "string" ? parseTextTime(value) : undefined;
	if (instant === undefined)
		throw answerInvalid(
			field.member,
			`the custom source answered ${JSON.stringify(value)} where a time was expected.`,
		);
	return formatTextTime(instant);
}

/**
 * A records page from a custom source, `limit` and one more rows, each with its place in the
 * order (the cells after its columns); refused when the source serves no records.
 */
export async function customRecords(ask: Asking, records: RecordsAsk): Promise<RecordRows> {
	const { query, span, page } = records;
	const read = ask.source.records;
	if (read === undefined)
		throw new EngineError(
			"RECORDS_UNAVAILABLE",
			`The data layer of "${query.source}" does not serve the rows behind its answers.`,
		);
	const { at } = ask;
	const field = (member: string) => fieldOf(at.model, (s) => seen(at, s), query.source, member);
	const columns = (query.dimensions ?? []).map((d) => field(d.member));
	const request: RecordsRead = {
		source: sourceOf(at.model, query.source),
		tenant: tenantOf(ask),
		calendar: ask.input.calendar,
		where: factWhere(at, query, span),
		columns,
		order: records.order.map(([name, dir]) => ({ field: field(`${query.source}.${name}`), dir })),
		key: records.key,
		limit: page.limit + 1,
		...(page.after === undefined ? {} : { after: page.after }),
	};
	checked(ask);
	const answered: unknown = await read(request, ask.context);
	const rows = listed(answered, request.source.name, "records read");
	const width = columns.length + request.order.length + request.key.length;
	if (rows.some((row) => row.length !== width))
		throw new EngineError(
			"ANSWER_INVALID",
			`The custom source answered a records read of "${request.source.name}" with a row that does not have ${width} cells: one per column asked for, then one per order field and key column.`,
		);
	return decodedFrom(request.source.name, "records read", () => ({
		rows: rows.map((row) => columns.map((c, i) => inColumn(c.member, () => cellOf(c, row[i])))),
		at: rows.map((row) => row.slice(columns.length).map((cell) => plainOf(cell))),
	}));
}
