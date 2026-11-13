import { EngineError } from "../../error/refusal";
import type { Cell } from "../../query/types";
import { formatTextTime, parseTextTime } from "../../time/instant";
import type { RecordsAsk } from "../reader";
import { type Asking, checked, tenantOf } from "./ask";
import { decodedFrom, plainOf } from "./cells";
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
		throw new TypeError(`The custom source answered ${JSON.stringify(value)} for a time.`);
	return formatTextTime(instant);
}

/** A records page from a custom source, `limit` and one more rows; refused when it has none. */
export async function customRecords(ask: Asking, records: RecordsAsk): Promise<Cell[][]> {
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
		offset: page.offset,
	};
	checked(ask);
	const rows = await read(request, ask.context);
	if (rows.some((row) => row.length !== columns.length))
		throw new TypeError(
			`The custom source answered a records read of "${request.source.name}" with a row that does not have ${columns.length} cells, one per column asked for.`,
		);
	return decodedFrom(request.source.name, "records read", () =>
		rows.map((row) => columns.map((c, i) => cellOf(c, row[i]))),
	);
}
