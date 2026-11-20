import { resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import { nearest } from "../model/validate/fields";
import { drillableMembers, drillMembers } from "../query/drill/fields";
import type { StoredQuery } from "../query/types";
import type { Issue } from "../types/primitives";
import type { ComparisonFields } from "./display";

function fieldReason(model: Model, source: string, field: string, choices: string[]) {
	const dimension = resolveDimension(model, source, field)?.dimension;
	if (dimension) {
		if (dimension.sensitive === true || dimension.hidden === true || dimension.drill === false)
			return "This dimension is excluded from drill-downs.";
		if (dimension.kind === "time") return "Time fields belong in the Over time view.";
		if (drillableMembers(model, source, () => true).includes(field))
			return "Add the field to the source’s drill.prefer list to enable it.";
	}
	const near = choices.find((id) => id === `${source}.${field}`) ?? nearest(field, choices);
	return near === undefined ? "" : `Did you mean "${near}"?`;
}

/** Only the host registering its own model receives suggested model members. */
function authorHint(
	model: Model,
	source: string,
	field: string,
	groups: { fixed: Set<string>; choices: string[] },
) {
	const { fixed, choices } = groups;
	const why = fixed.has(field)
		? "The table already groups by it."
		: fieldReason(model, source, field, choices);
	const offered =
		choices.length > 0
			? `Available fields: ${choices.join(", ")}.`
			: "The model offers no other breakdown fields.";
	return [why, offered].filter(Boolean).join(" ");
}

/** A row's sealed selection fixes its grouping fields. Its comparison needs another breakdown field. */
export function comparisonIssues(
	query: StoredQuery | undefined,
	comparisons: Readonly<Record<string, ComparisonFields>>,
	model: Model,
	options: { path: Issue["path"]; author: boolean },
): Issue[] {
	const { path, author } = options;
	const groups = query?.dimensions ?? [];
	if (!query || groups.length === 0)
		return [
			{
				code: "DISPLAY_INVALID",
				path,
				message: "A table with comparisons needs a grouping dimension in its main query.",
			},
		];
	const offered = drillMembers(model, query.source, () => true);
	const fixed = new Set(groups.map((group) => group.member));
	const choices = offered.filter((field) => !fixed.has(field));
	return Object.entries(comparisons).flatMap(([key, fields]) =>
		fields.flatMap((field, index) => {
			if (choices.includes(field)) return [];
			const hint = author
				? authorHint(model, query.source, field, { fixed, choices })
				: "Open Breakdown on this source to see the fields available to you.";
			return {
				code: "DISPLAY_INVALID" as const,
				path: [...path, key, index],
				message: `The comparison for "${key}" cannot group by "${field}". ${hint}`,
			};
		}),
	);
}
