import {
	isMark,
	type Model,
	parseMemberId,
	type ResultCell,
	resolveDimension,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { HttpError } from "./http";

/** The measure a query lists a source's values with: a plain count, the cheapest, else the first. */
export function listingMeasure(model: Model, member: string): string {
	const ref = parseMemberId(member);
	const source = ref === undefined ? undefined : model.sources[ref.source];
	const measures = source === undefined ? [] : Object.entries(source.measures);
	const measure = (measures.find(([, m]) => m.kind === "count" && !("distinct" in m)) ??
		measures[0])?.[0];
	if (ref === undefined || measure === undefined)
		throw new HttpError(
			400,
			"QUERY_INVALID",
			`"${member}" is not a member whose values can be listed.`,
		);
	return `${ref.source}.${measure}`;
}

/** The member that names a dimension's values, when the model gives it a label. */
export function labelMember(model: Model, source: string, member: string): string | undefined {
	const def = resolveDimension(model, source, member)?.dimension;
	if (def?.kind !== "string" || def.shownAs === undefined) return undefined;
	return `${member.slice(0, member.lastIndexOf("."))}.${def.shownAs}`;
}

/** Runs one query under the request's own viewer, lock and policy, and returns its rows. */
export type RunRows = (query: WireQuery) => Promise<{ rows: readonly (readonly ResultCell[])[] }>;

/**
 * Each value's label, read by one query grouped by the value and its label under the same
 * viewer and lock as the answer it labels, so a label never comes from a row the viewer cannot
 * read. A value with no label is left out, and shows as itself.
 */
export async function labelsOf(
	model: Model,
	at: { source: string; member: string; values: readonly unknown[] },
	run: RunRows,
): Promise<Record<string, string> | undefined> {
	const { source, member, values } = at;
	const label = labelMember(model, source, member);
	if (label === undefined) return undefined;
	const keys = [...new Set(values.filter((v): v is string => typeof v === "string"))];
	if (keys.length === 0) return {};
	const answer = await run({
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure: listingMeasure(model, member) }],
		dimensions: [
			{ id: "d1", member },
			{ id: "d2", member: label },
		],
		filters: { member, op: "in", values: keys },
		order: [{ by: "d1", dir: "asc" }],
		limit: keys.length,
	});
	const labels: Record<string, string> = {};
	for (const [key, name] of answer.rows)
		if (typeof key === "string" && typeof name === "string" && !(key in labels)) labels[key] = name;
	return labels;
}

/** The cells of one column across row sets, skipping marks. */
export function cellsAt(
	index: number,
	...sets: (readonly (readonly ResultCell[])[] | undefined)[]
) {
	return sets.flatMap((rows) =>
		(rows ?? []).flatMap((row) => {
			const cell = row[index];
			return cell === undefined || isMark(cell) ? [] : [cell];
		}),
	);
}
