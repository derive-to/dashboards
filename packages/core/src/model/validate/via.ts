import type { Issue } from "../../types/primitives";
import type { Model, SourceDef } from "../types";
import { issue, type Path, when } from "./issues";

/** A `via` must name a join of this source that reaches at most one parent row. */
export function viaJoinIssues(source: SourceDef, joinName: string, path: Path): Issue[] {
	const join = source.joins?.[joinName];
	if (!join) return [issue("VIA_JOIN_UNKNOWN", path, `There is no join named "${joinName}".`)];
	return when(
		join.relationship === "one_to_many",
		"VIA_NOT_TO_ONE",
		path,
		`"${joinName}" reaches many rows. A via needs a join to one parent.`,
	);
}

/** The joins a source's tenant and policy are reached through. */
/** The joins a source's rows are visible through: its tenant `via` and its policy `via`. */
export function viaJoins(source: SourceDef): string[] {
	const tenant = source.tenant !== undefined && "via" in source.tenant ? [source.tenant.via] : [];
	const policy = source.policy;
	if (policy === undefined || typeof policy !== "object" || !("via" in policy)) return tenant;
	return [...tenant, ...(typeof policy.via === "string" ? [policy.via] : policy.via)];
}

function viaTargets(model: Model): Map<string, string[]> {
	return new Map(
		Object.entries(model.sources ?? {}).map(([name, source]) => [
			name,
			viaJoins(source).flatMap((joinName) => {
				const to = source.joins?.[joinName]?.to;
				return to === undefined ? [] : [to];
			}),
		]),
	);
}

/** The first loop found from `start`, as a list of source names, or undefined. */
function findCycle(
	edges: ReadonlyMap<string, readonly string[]>,
	start: string,
	trail: readonly string[] = [],
): string[] | undefined {
	if (trail.includes(start)) return [...trail.slice(trail.indexOf(start)), start];
	for (const next of edges.get(start) ?? []) {
		const cycle = findCycle(edges, next, [...trail, start]);
		if (cycle) return cycle;
	}
	return undefined;
}

/** A row is visible through its parent. Following those links must never come back round. */
export function viaCycleIssues(model: Model): Issue[] {
	const edges = viaTargets(model);
	const seen = new Set<string>();
	const issues: Issue[] = [];
	for (const name of edges.keys()) {
		const cycle = findCycle(edges, name);
		if (!cycle) continue;
		const key = [...new Set(cycle)].toSorted().join(">");
		if (seen.has(key)) continue;
		seen.add(key);
		const loop = cycle.join(" -> ");
		issues.push(
			issue(
				"VIA_CYCLE",
				["sources", name],
				`Sources reach each other through via in a loop: ${loop}.`,
			),
		);
	}
	return issues;
}
