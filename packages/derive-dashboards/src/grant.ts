import type { DashOptions, Resource, Verb, Viewer } from "@derive-to/dashboards-core";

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

/** The `access` option is not one the server can ask: it names the option and what it must be. */
export class AccessOptionError extends Error {
	readonly option: "access" | "access.can" | "access.sensitive";
	constructor(option: AccessOptionError["option"], message: string) {
		super(message);
		this.name = "AccessOptionError";
		this.option = option;
	}
}

/**
 * The `access` option checked when the server is made, so a host that forgot it learns at start
 * which option is missing, not from a 500 on every request. Access is never open by default.
 */
export function checkAccess(options: { access?: unknown }): void {
	const { access } = options;
	if (typeof access !== "object" || access === null)
		throw new AccessOptionError(
			"access",
			"deriveDashboards needs `access: { can(viewer, verb, resource) }`: it decides who may do what, and there is no default.",
		);
	if (typeof Reflect.get(access, "can") !== "function")
		throw new AccessOptionError(
			"access.can",
			"`access.can` must be a function (viewer, verb, resource) that answers true to grant; anything else refuses.",
		);
	const sensitive: unknown = Reflect.get(access, "sensitive");
	if (sensitive !== undefined && typeof sensitive !== "function")
		throw new AccessOptionError(
			"access.sensitive",
			"`access.sensitive` is optional, and when given must be a function (viewer, member) that answers true to allow a sensitive member.",
		);
}
