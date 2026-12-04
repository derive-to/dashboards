import {
	type DashOptions,
	type Resource,
	StartError,
	type Verb,
	type Viewer,
} from "@derive-to/dashboards-core";
import { callAtOf } from "./scope";

/**
 * The one rule of access: a grant is the answer `true`, and nothing else. `"yes"`, `1`, an object
 * or a promise of one is not a grant, on every endpoint, the same way. Every question the library
 * asks of the host's `access` goes through this file; `test/grant.laws.test.ts` holds that no
 * other file reads `access.can`, `access.sensitive` or `access.everyRead`, and that each
 * endpoint grants exactly on `true`.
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
	const answer: unknown = await access.can(viewer, verb, resource, callAtOf(viewer));
	return answer === true;
}

/** The most questions asked of a host at once: a pool of connections is not handed a whole document's fields. */
const MOST_AT_ONCE = 16;

/**
 * Whether the host grants this viewer the verb on each of `resources`, in their order. They are
 * asked together, since a host's check may read its own database and a document names many
 * fields, but at most sixteen at a time: every field at once would queue behind a host's pool,
 * or open a query for each where there is none.
 */
export async function allowsEach(
	asked: { access: Access; viewer: Viewer; verb: Verb },
	resources: readonly Resource[],
): Promise<boolean[]> {
	const granted: boolean[] = [];
	const todo = resources.entries();
	// Each worker takes the next resource when its last answer is in; the workers run together.
	const work = async () => {
		for (const [at, resource] of todo) {
			// oxlint-disable-next-line no-await-in-loop -- one at a time for each worker, by design
			granted[at] = await allows(asked.access, asked.viewer, asked.verb, resource);
		}
	};
	await Promise.all(Array.from({ length: Math.min(MOST_AT_ONCE, resources.length) }, work));
	return granted;
}

/** Whether the host lets this viewer read a member the model marks sensitive: `sensitive` answered `true`. */
export function allowsSensitive(access: Access, viewer: Viewer, member: string): boolean {
	const answer: unknown = access.sensitive?.(viewer, member, callAtOf(viewer));
	return answer === true;
}

/**
 * Whether the host asks to be asked about each source and member on every read, for the person
 * reading (`access.everyRead`): only `true` turns it on.
 */
export function asksOnEveryRead(access: Access): boolean {
	const asked: unknown = access.everyRead;
	return asked === true;
}

/**
 * The `access` option is not one the server can ask: it names the option and what it must be. A
 * kind of `StartError`, code ACCESS_INVALID.
 */
export class AccessOptionError extends StartError {
	readonly option: "access" | "access.can" | "access.sensitive" | "access.everyRead";
	constructor(option: AccessOptionError["option"], message: string) {
		super("ACCESS_INVALID", [{ path: option.split("."), message }], { message });
		this.name = "AccessOptionError";
		this.option = option;
	}
}
