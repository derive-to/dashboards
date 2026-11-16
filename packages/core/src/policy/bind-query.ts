import type { BoundFilter, WireFilter } from "../query/filter";
import type { WireQuery } from "../query/types";
import type { Principal, Viewer } from "../types/viewer";
import { viewerValues } from "./bind";

/** No rows: what a filter is when a viewer value it needs is missing. */
const NOTHING: BoundFilter = { any: [] };

class Missing extends Error {}

function walk(filter: WireFilter, viewer: Viewer | undefined): WireFilter {
	if ("all" in filter) return { all: filter.all.map((f) => walk(f, viewer)) };
	if ("any" in filter) return { any: filter.any.map((f) => walk(f, viewer)) };
	if ("not" in filter) return { not: walk(filter.not, viewer) };
	if ("some" in filter) return { some: { ...filter.some, where: walk(filter.some.where, viewer) } };
	if ("none" in filter) return { none: { ...filter.none, where: walk(filter.none.where, viewer) } };
	if (!("viewer" in filter)) return filter;
	const values = viewer === undefined ? [] : viewerValues(viewer, filter.viewer);
	if (values.length === 0) throw new Missing();
	return { member: filter.member, op: filter.op, values };
}

/**
 * The filter with every viewer reference (`{ viewer: "id" }`) replaced by the signed-in viewer's
 * values, as a row policy binds them. When a value is missing (a public link, a viewer without
 * that attribute), the whole filter matches no rows: a missing value never makes a negated leaf
 * true. Variables are left as they are.
 */
export function bindViewer(filter: WireFilter, principal: Principal): WireFilter {
	const viewer = principal.channel === "user" ? principal.viewer : undefined;
	try {
		return walk(filter, viewer);
	} catch (error) {
		if (error instanceof Missing) return NOTHING;
		throw error;
	}
}

/** The query with the viewer bound in its filters and in each measure's own filter. */
export function bindQueryViewer(query: WireQuery, principal: Principal): WireQuery {
	return {
		...query,
		...(query.filters === undefined ? {} : { filters: bindViewer(query.filters, principal) }),
		measures: query.measures.map((m) =>
			m.filter === undefined ? m : { ...m, filter: bindViewer(m.filter, principal) },
		),
	};
}
