import { type ReadColumn, readColumns } from "../../model/storage";
import type { WireQuery } from "../../query/types";
import { INSTANTS } from "../../time/instant";
import type { Unread } from "../../value/stored";
import { answerSpans } from "../checks";
import { nanRefusal } from "../nan";
import { type Asking, answer, tenantOf } from "./ask";
import { intOf } from "./cells";
import { sourceOf } from "./fields";
import type { ReadFilter, ReadMeasure } from "./request";
import { factWhere, rangeWhere } from "./where";

const set = (column: string): ReadFilter => ({ column, op: "set", values: [] });

/**
 * The counts that find a column's unread values, in the contract every host answers already:
 * a time set but in no instant at all (`INSTANTS`); an exact value set, less those that read.
 */
function countsOf(c: ReadColumn, ranged: ReadFilter): ReadMeasure[] {
	if (c.kind === "time") {
		const time = { column: c.column, storage: c.storage };
		const ever: ReadFilter = { range: { time, from: INSTANTS.fromText, to: INSTANTS.toText } };
		return [{ kind: "count", where: { all: [set(c.column), { not: ever }] } }];
	}
	const where = { all: [ranged, set(c.column)] };
	const of = { terms: [{ column: c.column, coefficient: 1 }] };
	const counts: ReadMeasure[] = [
		{ kind: "count", where },
		{ kind: "count", of, numeric: c.numeric, where },
	];
	if (c.numeric.stored === "decimal")
		counts.push({
			kind: "count",
			where: { all: [ranged, { column: c.column, op: "equals", values: ["NaN"] }] },
		});
	return counts;
}

/**
 * The values a query's answer leaves out because they do not read as their column's storage:
 * one grouped read of the rows the query reads without its range, a time counted over all of
 * them (an unread time is in no range) and an exact value over those in the range.
 */
export async function customUnread(ask: Asking, query: WireQuery): Promise<Unread[]> {
	const columns = readColumns(ask.input.model, query);
	if (columns.length === 0) return [];
	const [span, previous] = answerSpans(ask.input, query);
	const current = rangeWhere(ask.at, query, span);
	const ranged =
		previous === undefined ? current : { any: [current, rangeWhere(ask.at, query, previous)] };
	const counts = columns.map((c) => countsOf(c, ranged));
	const [row] = await answer(ask, {
		source: sourceOf(ask.at.model, query.source),
		tenant: tenantOf(ask),
		calendar: ask.input.calendar,
		where: factWhere(ask.at, query),
		dimensions: [],
		measures: counts.flat(),
	});
	// No row: no row the query reads, so none left out.
	if (row === undefined) return [];
	let at = 0;
	return columns.flatMap((c, i) => {
		const cells = (counts[i] ?? []).map(() => intOf(row[at++]));
		const [first = 0n, second = 0n, nan = 0n] = cells;
		if (nan > 0n) throw nanRefusal();
		const count = Number(c.kind === "time" ? first : first - second);
		return count === 0 ? [] : [{ source: query.source, column: c.column, count }];
	});
}
