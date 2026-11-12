import { resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import { readsAround } from "../result/calc";
import type { Issue } from "../types/primitives";
import type { FormulaNode, WireQuery } from "./types";

const issue = (message: string, path: readonly (string | number)[]): Issue => ({
	code: "QUERY_INVALID",
	message,
	path,
});

type Ref = Extract<FormulaNode, { ref: string }>;

function refsOf(node: FormulaNode): Ref[] {
	if ("ref" in node) return [node];
	return "args" in node ? node.args.flatMap(refsOf) : [];
}

/**
 * A `total` or `previous` ref reads another row, where only measures and calcs of that row's
 * own values are defined. `previous` needs a comparison, over the whole range.
 */
function refIssues(query: WireQuery): Issue[] {
	const calcs = query.calc ?? [];
	const around = new Set<string>(calcs.filter((c) => readsAround(c.formula)).map((c) => c.as));
	const issues: Issue[] = [];
	for (const [i, c] of calcs.entries()) {
		const path = ["calc", i, "formula"];
		const refs = refsOf(c.formula).filter((r) => r.of !== undefined);
		for (const r of refs)
			if (around.has(r.ref))
				issues.push(issue(`"${r.ref}" reads another row, so it has no ${r.of ?? ""} value.`, path));
		if (refs.some((r) => r.of === "previous")) issues.push(...previousIssues(query, path));
	}
	return issues;
}

function previousIssues(query: WireQuery, path: readonly (string | number)[]): Issue[] {
	return [
		...(query.time?.compare === undefined
			? [issue("A previous value needs the query to compare with a period.", path)]
			: []),
		...(query.time?.grain === undefined
			? []
			: [issue("A previous value is over the whole range, so the query has no grain.", path)]),
	];
}

/** A dimension's own limit ranks its values, so it is not a time; one dimension may keep Other. */
function cutIssues(model: Model, query: WireQuery): Issue[] {
	const dims = query.dimensions ?? [];
	const issues = dims.flatMap((d, i) => {
		const time = resolveDimension(model, query.source, d.member)?.dimension.kind === "time";
		const at = (key: string) => ["dimensions", i, key];
		return [
			...(d.limit !== undefined || d.other !== true
				? []
				: [issue("Other needs the dimension's limit.", at("other"))]),
			...(d.limit !== undefined || d.rankBy === undefined
				? []
				: [issue("A ranking needs the dimension's limit.", at("rankBy"))]),
			...(d.limit !== undefined && time
				? [issue("A time dimension has no limit of its own.", at("limit"))]
				: []),
		];
	});
	if (dims.filter((d) => d.other === true).length > 1)
		issues.push(issue("Only one dimension may keep Other.", ["dimensions"]));
	return issues;
}

/** The rules for formulas that read other rows, and for dimension limits. */
export function derivedIssues(model: Model, query: WireQuery): Issue[] {
	return [...refIssues(query), ...cutIssues(model, query)];
}
