import type { z } from "zod";

type BranchIssue = { code: string; path: readonly PropertyKey[]; message: string };

const quoted = (keys: readonly string[]) => keys.map((key) => `\`${key}\``);

function oneOf(keys: readonly string[]): string {
	const words = quoted([...new Set(keys)]);
	return words.length < 2
		? (words[0] ?? "")
		: `${words.slice(0, -1).join(", ")} or ${words.at(-1) ?? ""}`;
}

/** Whether every problem with a branch is a key the input does not have. */
function onlyMissing(issues: readonly BranchIssue[], own: readonly string[]): boolean {
	return issues.every(
		(issue) =>
			issue.code === "invalid_type" &&
			issue.path.length === 1 &&
			!own.includes(String(issue.path[0])),
	);
}

function described(issue: BranchIssue | undefined): string | undefined {
	if (issue === undefined) return undefined;
	const where = issue.path.map(String).join(".");
	return where === "" ? issue.message : `${where}: ${issue.message}`;
}

/**
 * The error for a union of object shapes, each named by the keys that tell it apart. Instead of
 * zod's bare "Invalid input", it picks the shape the input shares the most of those keys with and
 * reports that shape's own first problem, with its path; when the input is several shapes away
 * from complete, it names the keys any of them needs.
 */
export function unionError(shapes: readonly (readonly string[])[]): z.core.$ZodErrorMap {
	return (issue) => {
		if (issue.code !== "invalid_union") return;
		const { input } = issue;
		const all = shapes.map((keys) => keys[0] ?? "");
		if (typeof input !== "object" || input === null || Array.isArray(input))
			return `Expected an object with ${oneOf(all)}.`;
		const own = Object.keys(input);
		const scores = shapes.map((keys) => keys.filter((key) => own.includes(key)).length);
		const best = Math.max(...scores);
		const picked = scores.flatMap((score, at) => (score === best ? [at] : []));
		const branches = picked.map((at): readonly BranchIssue[] => issue.errors[at] ?? []);
		if (best === 0) return `Expected an object with ${oneOf(all)}.`;
		if (picked.length > 1 && branches.every((branch) => onlyMissing(branch, own)))
			return `Needs ${oneOf(branches.flatMap((branch) => branch.map((it) => String(it.path[0]))))}.`;
		return described(branches[0]?.[0]);
	};
}
