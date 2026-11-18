import { entryAliases, type Widget } from "@derive-to/dashboards-core";

/**
 * How a widget's `display` names an entry of its query, as the id its column has in the answer.
 * The answer names a query's entries by place (m1.. measures, d1.. groups, c1.. calcs), as the
 * server runs it (core's `entryAliases` is that rule); `display` names them as the widget's
 * query does. An id the query does not have is given back as it is, so a column's own id
 * still names it.
 */
export function answerIds(widget: { queries?: Widget["queries"] }): (entry: string) => string {
	// A widget drawn by hand may carry no queries: its display then names the answer's own ids.
	const query = widget.queries?.main;
	const ids = query === undefined ? undefined : entryAliases(query);
	return (entry) => ids?.get(entry) ?? entry;
}
