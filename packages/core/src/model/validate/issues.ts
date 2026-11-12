import type { ModelIssueCode } from "../../error/codes";
import type { Issue } from "../../types/primitives";

export type Path = readonly (string | number)[];

export function issue(code: ModelIssueCode, path: Path, message: string): Issue {
	return { code, path, message };
}

/** One issue when the condition holds, none otherwise. */
export function when(
	condition: boolean,
	code: ModelIssueCode,
	path: Path,
	message: string,
): Issue[] {
	return condition ? [issue(code, path, message)] : [];
}

const IDENTIFIER = /^[a-z][a-z0-9_]*$/iu;

export function nameIssues(name: string, path: Path): Issue[] {
	return when(!IDENTIFIER.test(name), "NAME_INVALID", path, `"${name}" is not a valid name.`);
}
