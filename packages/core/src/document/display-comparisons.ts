import { parseMemberId, type ResolvedDimension, resolveDimension } from "../model/member";
import { isSensitive } from "../model/sensitive";
import type { Model } from "../model/types";
import { nearest } from "../model/validate/fields";
import { drillableMembers, drillMembers } from "../query/drill/fields";
import type { StoredQuery } from "../query/types";
import type { Issue } from "../types/primitives";
import type { ComparisonFields } from "./display";

/** Whether a drill never reads a field: hidden, marked `drill: false`, or sensitive by the one rule. */
function excluded(model: Model, resolved: ResolvedDimension, field: string): boolean {
	const { dimension } = resolved;
	if (dimension.hidden === true || dimension.drill === false) return true;
	return isSensitive(model, resolved.source, parseMemberId(field)?.name ?? "");
}

function fieldReason(model: Model, source: string, field: string, choices: string[]) {
	const resolved = resolveDimension(model, source, field);
	if (resolved) {
		if (excluded(model, resolved, field)) return "This dimension is excluded from drill-downs.";
		if (resolved.dimension.kind === "time") return "Time fields belong in the Over time view.";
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
	groups: { fixed: ReadonlySet<string>; choices: string[] },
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

/**
 * What a table's comparisons cannot be by its query alone, with no model: any at all when the
 * query groups by nothing, since a comparison opens from a row's group; else a comparison by a
 * field the query groups by, since a row's selection fixes it. `fixed` is the fields the query
 * groups by, and `refused` each comparison key with one of them, in the order given.
 */
export type ByQuery =
	| { grouped: false }
	| { grouped: true; fixed: ReadonlySet<string>; refused: readonly string[] };

/** The comparisons a table's query alone refuses, as `ByQuery` says. */
export function comparisonsByQuery(
	query: StoredQuery | undefined,
	comparisons: Readonly<Record<string, ComparisonFields>>,
): ByQuery {
	const groups = query?.dimensions ?? [];
	if (groups.length === 0) return { grouped: false };
	const fixed = new Set(groups.map((group) => group.member));
	const refused = Object.keys(comparisons).filter((key) =>
		(comparisons[key] ?? []).some((field) => fixed.has(field)),
	);
	return { grouped: true, fixed, refused };
}

/** A row's sealed selection fixes its grouping fields. Its comparison needs another breakdown field. */
export function comparisonIssues(
	query: StoredQuery | undefined,
	comparisons: Readonly<Record<string, ComparisonFields>>,
	model: Model,
	options: { path: Issue["path"]; author: boolean },
): Issue[] {
	const { path, author } = options;
	const byQuery = comparisonsByQuery(query, comparisons);
	if (!query || !byQuery.grouped)
		return [
			{
				code: "DISPLAY_INVALID",
				path,
				message: "A table with comparisons needs a grouping dimension in its main query.",
			},
		];
	const offered = drillMembers(model, query.source, () => true);
	const { fixed } = byQuery;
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
