import type { WireFilter } from "../../query/filter";
import type { Issue } from "../../types/primitives";
import type { DimensionDef, Model } from "../types";
import { issue, type Path, when } from "./issues";

export type ResolvedDimension = { source: string; join?: string; dimension: DimensionDef };

/**
 * Finds a dimension from a member id written relative to a source: `source.dim` or
 * `source.join.dim`. One hop only, and never through a join to many rows.
 */
export function resolveDimension(
	model: Model,
	sourceName: string,
	memberId: string,
): ResolvedDimension | undefined {
	const [head, second, third, ...rest] = memberId.split(".");
	if (head !== sourceName || second === undefined || rest.length > 0) return undefined;
	return third === undefined
		? ownDimension(model, sourceName, second)
		: joinedDimension(model, sourceName, second, third);
}

function ownDimension(
	model: Model,
	sourceName: string,
	name: string,
): ResolvedDimension | undefined {
	const dimension = model.sources[sourceName]?.dimensions[name];
	return dimension ? { source: sourceName, dimension } : undefined;
}

function joinedDimension(
	model: Model,
	sourceName: string,
	joinName: string,
	name: string,
): ResolvedDimension | undefined {
	const join = model.sources[sourceName]?.joins?.[joinName];
	if (!join || join.relationship === "one_to_many") return undefined;
	const dimension = model.sources[join.to]?.dimensions[name];
	return dimension ? { source: join.to, join: joinName, dimension } : undefined;
}

/** A filter written in the model may not name a viewer value, a variable or an unknown member. */
export function modelFilterIssues(
	model: Model,
	sourceName: string,
	filter: WireFilter,
	path: Path,
): Issue[] {
	const recurse = (child: WireFilter, ...more: (string | number)[]) =>
		modelFilterIssues(model, sourceName, child, [...path, ...more]);
	if ("all" in filter) return filter.all.flatMap((child, i) => recurse(child, "all", i));
	if ("any" in filter) return filter.any.flatMap((child, i) => recurse(child, "any", i));
	if ("not" in filter) return recurse(filter.not, "not");
	if ("some" in filter) return childFilterIssues(model, sourceName, filter.some, [...path, "some"]);
	if ("none" in filter) return childFilterIssues(model, sourceName, filter.none, [...path, "none"]);
	return [
		...when(
			!("values" in filter),
			"MODEL_FILTER_NOT_BOUND",
			path,
			"A filter in the model cannot use a viewer value or a variable.",
		),
		...when(
			resolveDimension(model, sourceName, filter.member) === undefined,
			"FILTER_MEMBER_UNKNOWN",
			[...path, "member"],
			`"${filter.member}" is not a dimension of "${sourceName}".`,
		),
	];
}

function childFilterIssues(
	model: Model,
	sourceName: string,
	inner: { join: string; where: WireFilter },
	path: Path,
): Issue[] {
	const join = model.sources[sourceName]?.joins?.[inner.join];
	if (!join) {
		return [
			issue("FILTER_JOIN_UNKNOWN", [...path, "join"], `There is no join named "${inner.join}".`),
		];
	}
	return [
		...when(
			join.relationship !== "one_to_many",
			"FILTER_JOIN_NOT_TO_MANY",
			[...path, "join"],
			`"${inner.join}" does not reach many rows, so some and none do not apply to it.`,
		),
		...modelFilterIssues(model, join.to, inner.where, [...path, "where"]),
	];
}
