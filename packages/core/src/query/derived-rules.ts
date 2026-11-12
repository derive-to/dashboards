import { resolveDimension } from "../model/member";
import type { Model } from "../model/types";
import type { Issue } from "../types/primitives";
import type { FormulaNode, WireQuery } from "./types";

const issue = (message: string, path: readonly (string | number)[]): Issue => ({
	code: "QUERY_INVALID",
	message,
	path,
});

function refs(node: FormulaNode): string[] {
	if ("ref" in node) return [node.ref];
	return "args" in node ? node.args.flatMap(refs) : [];
}

/** A calc with a function is a final value: no other calc reads it; `change` needs a comparison. */
function fnIssues(query: WireQuery): Issue[] {
	const calcs = query.calc ?? [];
	const withFn = new Set<string>(calcs.filter((c) => c.fn !== undefined).map((c) => c.as));
	const issues: Issue[] = [];
	for (const [i, c] of calcs.entries()) {
		for (const ref of refs(c.formula))
			if (withFn.has(ref))
				issues.push(
					issue(`The calc reads "${ref}", whose function makes it a final value.`, ["calc", i]),
				);
		if (c.fn === "change") issues.push(...changeIssues(query, i));
	}
	return issues;
}

function changeIssues(query: WireQuery, i: number): Issue[] {
	return [
		...(query.time?.compare === undefined
			? [issue("A change needs the query to compare with a period.", ["calc", i, "fn"])]
			: []),
		...(query.time?.grain === undefined
			? []
			: [issue("A change is over the whole range, so the query has no grain.", ["calc", i, "fn"])]),
	];
}

/** A dimension's own limit ranks its values, so it is not a time; one dimension may keep Other. */
function cutIssues(model: Model, query: WireQuery): Issue[] {
	const issues: Issue[] = [];
	const dims = query.dimensions ?? [];
	for (const [i, d] of dims.entries()) {
		if (d.other === true && d.limit === undefined)
			issues.push(issue("Other needs the dimension's limit.", ["dimensions", i, "other"]));
		const kind = resolveDimension(model, query.source, d.member)?.dimension.kind;
		if (d.limit !== undefined && kind === "time")
			issues.push(issue("A time dimension has no limit of its own.", ["dimensions", i, "limit"]));
	}
	if (dims.filter((d) => d.other === true).length > 1)
		issues.push(issue("Only one dimension may keep Other.", ["dimensions"]));
	return issues;
}

/** The rules for calc functions and dimension limits. */
export function derivedIssues(model: Model, query: WireQuery): Issue[] {
	return [...fnIssues(query), ...cutIssues(model, query)];
}
