import type { z } from "zod";
import { nearest } from "../model/validate/fields";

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

/**
 * A branch's problem as one line, with its path. A key the branch does not take comes first: it
 * is usually a misspelling, and its message names the key it most likely meant.
 */
function described(issues: readonly BranchIssue[] | undefined): string | undefined {
	const issue = issues?.find((it) => it.code === "unrecognized_keys") ?? issues?.[0];
	if (issue === undefined) return undefined;
	const where = issue.path.map(String).join(".");
	return where === "" ? issue.message : `${where}: ${issue.message}`;
}

/** How deep a branch's problems lie: the longest path among them. */
const depth = (issues: readonly BranchIssue[]) =>
	Math.max(0, ...issues.map((it) => it.path.length));

/** "Expected an object with …", and the key the input most likely meant when one is close. */
function expected(all: readonly string[], own: readonly string[]): string {
	const near = own.map((key) => nearest(key, all)).find((key) => key !== undefined);
	return `Expected an object with ${oneOf(all)}.${near === undefined ? "" : ` Did you mean "${near}"?`}`;
}

/**
 * How well an input's keys fit a shape: two for each of its keys the input has, and one for each
 * the input nearly has (`variablex` for `variable`), so a misspelling still points at its shape.
 */
function fit(keys: readonly string[], own: readonly string[]): number {
	const exact = keys.filter((key) => own.includes(key)).length;
	const missing = keys.filter((key) => !own.includes(key));
	const near = own.filter((key) => !keys.includes(key) && nearest(key, missing) !== undefined);
	return exact * 2 + near.length;
}

/**
 * The error for a union of object shapes, each named by the keys that tell it apart. Instead of
 * zod's bare "Invalid input", it picks the shape the input shares the most of those keys with and
 * reports that shape's own problem, an unknown key first, with its path; when the input is
 * several shapes away from complete, it names the keys any of them needs.
 */
export function unionError(shapes: readonly (readonly string[])[]): z.core.$ZodErrorMap {
	return (issue) => {
		if (issue.code !== "invalid_union") return;
		const { input } = issue;
		const all = shapes.flatMap((keys) => keys.slice(0, 1));
		if (typeof input !== "object" || input === null || Array.isArray(input))
			return `Expected an object with ${oneOf(all)}.`;
		const own = Object.keys(input);
		const scores = shapes.map((keys) => fit(keys, own));
		const best = Math.max(...scores);
		const picked = scores.flatMap((score, at) => (score === best ? [at] : []));
		const branches = picked.map((at): readonly BranchIssue[] => issue.errors[at] ?? []);
		if (best === 0) return expected(all, own);
		if (picked.length > 1 && branches.every((branch) => onlyMissing(branch, own)))
			return `Needs ${oneOf(branches.flatMap((branch) => branch.map((it) => String(it.path[0]))))}.`;
		// Of shapes that fit as well, the one the input got furthest into: an `abs` node whose
		// argument is wrong, not the `+` node its `op` is not.
		return described(branches.toSorted((a, b) => depth(b) - depth(a))[0]);
	};
}
