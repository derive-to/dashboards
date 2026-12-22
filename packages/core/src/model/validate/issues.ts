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

/** Names JavaScript objects reserve: as a key they would set or shadow an object's prototype. */
export const RESERVED_KEY = /^(?:__proto__|constructor|prototype)$/u;

/** Whether the stored map schema reserves this name. */
export const isReservedKey = (name: string) => RESERVED_KEY.test(name);

/** A model name: an identifier, and never a name objects reserve (input map keys share the list). */
export function nameIssues(name: string, path: Path): Issue[] {
	if (RESERVED_KEY.test(name))
		return [
			issue("NAME_INVALID", path, `"${name}" is reserved and cannot be a name; pick another.`),
		];
	return when(!IDENTIFIER.test(name), "NAME_INVALID", path, `"${name}" is not a valid name.`);
}
