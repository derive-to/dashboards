import { type Model, parseMemberId } from "@derive-to/dashboards-core";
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
