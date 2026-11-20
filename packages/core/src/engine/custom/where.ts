import type { WireQuery } from "../../query/types";
import { formatTextTime } from "../../time/instant";
import type { Span } from "../../time/range";
import { bound } from "../measure";
import { queryTime } from "../time";
import { joinOf } from "./fields";
import type { ReadFilter } from "./request";
import { type Binding, boundFilter, seen } from "./seen";

/** The query's range on its time column; true (`{ all: [] }`) with no range. */
export function rangeWhere(at: Binding, query: WireQuery, span: Span | undefined): ReadFilter {
	const time = queryTime(at, query);
	if (time === undefined || span === undefined) return { all: [] };
	return {
		range: {
			time: { column: time.column, storage: time.storage },
			from: formatTextTime(span.from),
			to: formatTextTime(span.to),
		},
	};
}

/** The fact rows a query reads: seen, the query's filters, every guard, and the range. */
export function factWhere(at: Binding, query: WireQuery, span?: Span): ReadFilter {
	const fact = query.source;
	const guards = at.plan.guards.map((g): ReadFilter => {
		const join = joinOf(at.model, fact, g.join);
		const where = { all: [seen(at, join.to), boundFilter(at, join.to, g.filter)] };
		return { exists: { join, where } };
	});
	const filters = bound(query.filters);
	const timed = span !== undefined && queryTime(at, query) !== undefined;
	const range = timed ? [rangeWhere(at, query, span)] : [];
	return {
		all: [
			seen(at, fact),
			...(filters === undefined ? [] : [boundFilter(at, fact, filters)]),
			...guards,
			...range,
		],
	};
}
