import type { DrillStep, Selection } from "./types";

/** The fields a step names. */
export function stepMembers(step: DrillStep): readonly string[] {
	if ("group" in step) return step.group.map((g) => g.member);
	if ("search" in step) return [step.search.member];
	return "other" in step ? step.other.members : [step.bucket.member];
}

/** The fields a selection fixes: its group values and time window, not its Other or search. */
const fixed = (selection: Selection) =>
	new Set(
		selection.steps
			.filter((s) => !("other" in s) && !("search" in s))
			.flatMap((s) => stepMembers(s)),
	);

/** The fields a path fixes to one value, and those it cuts an Other on (Breakdown offers those again). */
export function pathFields(steps: readonly DrillStep[]) {
	return {
		fixed: steps.flatMap((s) => ("group" in s || "bucket" in s ? stepMembers(s) : [])),
		other: steps.flatMap((s) => ("other" in s ? s.other.members : [])),
	};
}

/**
 * Which selections of a path stay, by index: a click on a field the path already fixes replaces
 * that step and drops the ones after it, so a path never fixes a field twice. Under Other the
 * same field may be clicked again: it narrows to one of the values Other left out.
 */
export function keptPath(path: readonly Selection[]): number[] {
	const kept: number[] = [];
	for (const [i, selection] of path.entries()) {
		const fields = fixed(selection);
		const clash = kept.findIndex((k) => {
			const earlier = path[k];
			return earlier !== undefined && [...fixed(earlier)].some((m) => fields.has(m));
		});
		if (clash >= 0) kept.splice(clash);
		kept.push(i);
	}
	return kept;
}
