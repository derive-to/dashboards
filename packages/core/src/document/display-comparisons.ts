import type { Model } from "../model/types";
import { drillMembers } from "../query/drill/fields";
import type { StoredQuery } from "../query/types";
import type { Issue } from "../types/primitives";
import type { ComparisonFields } from "./display";

/** A row's sealed selection fixes its grouping fields. Its comparison needs a different breakdown field. */
export function comparisonIssues(
	query: StoredQuery | undefined,
	comparisons: Readonly<Record<string, ComparisonFields>>,
	model: Model,
	path: Issue["path"],
): Issue[] {
	const groups = query?.dimensions ?? [];
	if (!query || groups.length === 0)
		return [
			{
				code: "DISPLAY_INVALID",
				path,
				message: "A table with comparisons needs a grouping dimension in its main query.",
			},
		];
	const offered = new Set(drillMembers(model, query.source, () => true));
	const fixed = new Set(groups.map((group) => group.member));
	return Object.entries(comparisons).flatMap(([key, fields]) =>
		fields.flatMap((field) => {
			if (offered.has(field) && !fixed.has(field)) return [];
			const why = fixed.has(field)
				? "the table already groups by it"
				: "choose a breakdown dimension from this source, and add free-text fields to its drill.prefer list";
			return [
				{
					code: "DISPLAY_INVALID" as const,
					path,
					message: `The comparison for "${key}" cannot group by "${field}": ${why}.`,
				},
			];
		}),
	);
}
