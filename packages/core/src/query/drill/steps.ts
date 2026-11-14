import type { DrillStep, Selection } from "./types";

/** The fields a step names. */
export function stepMembers(step: DrillStep): readonly string[] {
	if ("group" in step) return step.group.map((g) => g.member);
	return "other" in step ? step.other.members : [step.bucket.member];
}

/** The fields a selection fixes: its group values and time window, not its Other. */
const fixed = (selection: Selection) =>
	new Set(selection.steps.filter((s) => !("other" in s)).flatMap((s) => stepMembers(s)));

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
