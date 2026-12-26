import {
	canonical,
	type DashOptions,
	type Resource,
	StartError,
	type Verb,
	type Viewer,
} from "@derive-to/dashboards-core";
import { answersOf, onceEach } from "./once";
import { callAtOf, isCalling } from "./scope";

/**
 * The one rule of access: a grant is the answer `true`, and nothing else. `"yes"`, `1`, an object
 * or a promise of one is not a grant, on every endpoint, the same way. Every question the library
 * asks of the host's `access` goes through this file; `test/grant.laws.test.ts` holds that no
 * other file reads `access.can`, `access.sensitive` or `access.everyRead`, and that each
 * endpoint grants exactly on `true`.
 *
 * Each question is put to the host once in a call, whoever asks it and however many widgets need
 * it: the answer, or what the host threw, is kept with the call's own viewer and goes with it.
 * No caller passes a memory along, so none can forget to. Outside a call nothing is kept.
 */

type Access = DashOptions["access"];

const grants = onceEach<Promise<boolean>>();
const marks = onceEach<boolean>();

/** Whether the host grants this viewer the verb on the resource: its `can` answered `true`. */
export function allows(
	access: Access,
	viewer: Viewer,
	verb: Verb,
	resource: Resource,
): Promise<boolean> {
	const ask = async () => {
		// Typed boolean, but a host's code answers what it answers: only `true` itself grants.
		const answer: unknown = await access.can(viewer, verb, resource, callAtOf(viewer));
		return answer === true;
	};
	return isCalling(viewer) ? grants(answersOf(viewer), canonical([verb, resource]), ask) : ask();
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
	const ask = () => {
		const answer: unknown = access.sensitive?.(viewer, member, callAtOf(viewer));
		return answer === true;
	};
	return isCalling(viewer) ? marks(answersOf(viewer), member, ask) : ask();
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
