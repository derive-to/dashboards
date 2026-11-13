import { isOp, type WireFilter } from "../../query/filter";
import type { Issue } from "../../types/primitives";
import { resolveDimension } from "../member";
import type { Model } from "../types";
import { issue, type Path, when } from "./issues";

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
		...opIssues(filter.op, [...path, "op"]),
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

/** An operator, which the types hold but a model read from JSON or JavaScript may not. */
export function opIssues(op: unknown, path: Path): Issue[] {
	return when(
		!isOp(op),
		"FILTER_OP_UNKNOWN",
		path,
		`"${String(op)}" is not an operator. Use one of equals, notEquals, in, notIn, contains, notContains, startsWith, gt, gte, lt, lte, between, set, notSet.`,
	);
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
