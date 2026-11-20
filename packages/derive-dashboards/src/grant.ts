import {
	type DashOptions,
	type Resource,
	StartError,
	type Verb,
	type Viewer,
} from "@derive-to/dashboards-core";

/**
 * The one rule of access: a grant is the answer `true`, and nothing else. `"yes"`, `1`, an object
 * or a promise of one is not a grant, on every endpoint, the same way. Every question the library
 * asks of the host's `access` goes through this file; `test/grant.laws.test.ts` holds that no
 * other file reads `access.can` or `access.sensitive`, and that each endpoint grants exactly on
 * `true`.
 */

type Access = DashOptions["access"];

/** Whether the host grants this viewer the verb on the resource: its `can` answered `true`. */
export async function allows(
	access: Access,
	viewer: Viewer,
	verb: Verb,
	resource: Resource,
): Promise<boolean> {
	// Typed boolean, but a host's code answers what it answers: only `true` itself grants.
	const answer: unknown = await access.can(viewer, verb, resource);
	return answer === true;
}

/** Whether the host lets this viewer read a member the model marks sensitive: `sensitive` answered `true`. */
export function allowsSensitive(access: Access, viewer: Viewer, member: string): boolean {
	const answer: unknown = access.sensitive?.(viewer, member);
	return answer === true;
}

/**
 * The `access` option is not one the server can ask: it names the option and what it must be. A
 * kind of `StartError`, code ACCESS_INVALID.
 */
export class AccessOptionError extends StartError {
	readonly option: "access" | "access.can" | "access.sensitive";
	constructor(option: AccessOptionError["option"], message: string) {
		super("ACCESS_INVALID", [{ path: option.split("."), message }], { message });
		this.name = "AccessOptionError";
		this.option = option;
	}
}
