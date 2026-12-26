import { answersOf, onceEach } from "./once";

/** What a load is told apart by: ids and flags, never a viewer or another object. */
type Part = string | number | boolean;

/**
 * Loads something once per request, for the callbacks a host gives (`viewer`, `context.resolve`,
 * its grants, `hosted.get`, connections): whoever asks for the same arguments in the same
 * request shares one load, while it is on its way too, and the next request loads afresh.
 *
 * ```ts
 * const grantsOf = perRequest((request, viewerId: string) => db.grantsOf(viewerId));
 *
 * access: {
 *   can: async (viewer, verb, resource, at) =>
 *     (await grantsOf(at?.request, viewer.id)).allows(verb, resource),
 * }
 * ```
 *
 * Name in the arguments everything the answer depends on, the viewer's id first. The check a
 * write passes loads again, so nothing is saved on rules read before it. With no request (a check
 * at start, a job) nothing is kept and each call loads. It is for values, not for connections or
 * transactions: nothing is closed when the request ends.
 */
export function perRequest<Args extends readonly Part[], T>(
	load: (request: Request | undefined, ...args: Args) => T,
): (request: Request | undefined, ...args: Args) => T {
	const once = onceEach<T>();
	return (request, ...args) => {
		const run = () => load(request, ...args);
		return request === undefined ? run() : once(answersOf(request), JSON.stringify(args), run);
	};
}
