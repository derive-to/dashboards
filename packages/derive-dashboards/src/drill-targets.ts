import { canonical, type Primitive, type WireQuery } from "@derive-to/dashboards-core";
import { KEY_FIELD, ROW_COUNT } from "@derive-to/dashboards-core/engine";
import { drillRead } from "./drill-access";
import type { Opened } from "./drill-open";

/**
 * Which of a page's distinct values name a row of the linked source this viewer can see: one
 * read of that source under the viewer's own tenant and row rules, by its key. A value whose row
 * they cannot see stays a plain value, with no link to a page that would refuse them.
 */
export async function visibleTargets(
	o: Opened,
	target: { source: string; name: string },
	values: readonly Primitive[],
): Promise<Set<string>> {
	if (values.length === 0) return new Set();
	// The drill's own hidden key field (`KEY_FIELD`): every one-column key has one.
	const member = `${target.source}.${KEY_FIELD}`;
	const query: WireQuery = {
		kind: "aggregate",
		source: target.source,
		measures: [{ id: "m1", measure: `${target.source}.${ROW_COUNT}` }],
		dimensions: [{ id: "d1", member }],
		filters: { member, op: "in", values: [...values] },
	};
	const answer = await drillRead(o, query, [member]);
	return new Set(answer.rows.map((row) => canonical(row[0] ?? null)));
}
