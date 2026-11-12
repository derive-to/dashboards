import type { Model, PolicyFilter, RowPolicy } from "../model/types";
import type { BoundPolicyFilter } from "../query/compose";
import type { ViewerRef } from "../query/filter";
import type { Principal, Viewer } from "../types/viewer";
import { selectRule } from "./match";

export type BoundRule = "all" | "none" | BoundPolicyFilter;

/** The viewer's values for a reference. Empty when the viewer does not have it. */
export function viewerValues(viewer: Viewer, ref: ViewerRef): readonly string[] {
	if (ref === "id") return viewer.id === "" ? [] : [viewer.id];
	if (ref === "roles") return viewer.roles ?? [];
	const value = viewer.attributes?.[ref.slice("attributes.".length)];
	if (value === undefined) return [];
	return typeof value === "string" ? [value] : value;
}

function bindAll(
	parts: readonly PolicyFilter[],
	viewer: Viewer | undefined,
): BoundPolicyFilter[] | undefined {
	const bound = parts.map((part) => bindFilter(part, viewer));
	return bound.every((part) => part !== undefined) ? bound : undefined;
}

/**
 * Replaces every viewer reference by the viewer's values. Returns undefined when any
 * reference has no value: a missing value must never make a negated leaf true, so the whole
 * rule is refused instead.
 */
export function bindFilter(
	filter: PolicyFilter,
	viewer: Viewer | undefined,
): BoundPolicyFilter | undefined {
	if ("all" in filter) {
		const all = bindAll(filter.all, viewer);
		return all && { all };
	}
	if ("any" in filter) {
		const any = bindAll(filter.any, viewer);
		return any && { any };
	}
	if ("not" in filter) {
		const not = bindFilter(filter.not, viewer);
		return not && { not };
	}
	if ("values" in filter) return filter;
	const values = viewer === undefined ? [] : viewerValues(viewer, filter.viewer);
	return values.length === 0 ? undefined : { column: filter.column, op: filter.op, values };
}

/**
 * What a row policy allows one principal to read.
 *
 * - No rule applies: no rows.
 * - The first rule that applies wins.
 * - A rule that needs a viewer value the viewer does not have: no rows.
 *
 * "all" is returned only when a rule that applies says "all". Nothing defaults to it.
 */
export function bindPolicy(policy: RowPolicy, principal: Principal): BoundRule {
	const selected = selectRule(policy, principal);
	if (selected === undefined) return "none";
	const allow = selected.rule.allow;
	if (allow === "all" || allow === "none") return allow;
	const viewer = principal.channel === "user" ? principal.viewer : undefined;
	return bindFilter(allow, viewer) ?? "none";
}

/** `"all"` on a source means one rule that allows every row, for signed-in users only. */
const ALL_FOR_USERS: RowPolicy = { rules: [{ allow: "all" }] };

/** The row policy a source names. An unknown name has no rules, so it allows no rows. */
export function namedPolicy(model: Model, name: string): RowPolicy {
	if (name === "all") return ALL_FOR_USERS;
	return model.policies?.[name] ?? { rules: [] };
}
