import { canonical, type Primitive, type WireQuery } from "@derive-to/dashboards-core";
import { KEY_FIELD, ROW_COUNT } from "@derive-to/dashboards-core/internal";
import { keptFromKey } from "./authorize";
import { drillRead, mayList } from "./drill-access";
import type { Opened } from "./drill-open";
import { allows } from "./grant";
import { HttpError } from "./http";

/**
 * Whether distinct values may link to another source's rows: the viewer may list its rows, view
 * that source itself, and read its key, which a link is made of (neither rule keeps them from a
 * key column, however it was marked, or from a member that shows it). The tile's own grant
 * never stands in for a source it did not read.
 */
export async function mayLink(o: Opened, source: string): Promise<boolean> {
	const { principal } = o.scope;
	if (principal.channel !== "user") return false;
	const { options } = o.x.rt;
	const [records, own, kept] = await Promise.all([
		mayList(o.scope, source),
		allows(options.access, principal.viewer, "view", { kind: "source", id: source }),
		keptFromKey(options, principal, source, o.x.asked),
	]);
	return records && own && !kept;
}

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
	try {
		const answer = await drillRead(o, query, [member]);
		return new Set(answer.rows.map((row) => canonical(row[0] ?? null)));
	} catch (error) {
		// A key this viewer may not read leaves every value plain; the list itself still answers.
		if (error instanceof HttpError && error.status === 403) return new Set();
		throw error;
	}
}
