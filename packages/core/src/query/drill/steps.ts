import type { DrillStep } from "./types";

/** The fields a step names. */
export function stepMembers(step: DrillStep): readonly string[] {
	if ("group" in step) return step.group.map((g) => g.member);
	return "other" in step ? step.other.members : [step.bucket.member];
}
