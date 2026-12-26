/**
 * Asking once: what one call has been told so far, kept so each question is put once however
 * many widgets need its answer.
 *
 * Every per-call memory is one of these: the host's grants (`grant.ts`), the stored row a check
 * reads (`request-rows.ts`), what a host loads for its own rules (`perRequest`), the document
 * (`dashboards.ts`), that document as its reader sees it (`shown-doc.ts`) and the rows of a query
 * two widgets share (`execute.ts`). An answer hangs on
 * an owner that stands for the call, so two calls never share one and it goes when the call
 * goes. It is not a cache: the next call asks again.
 */

/** What asking gave, to give again: the answer, or what was thrown. */
function settled<T>(ask: () => T): () => T {
	try {
		const answer = ask();
		return () => answer;
	} catch (error) {
		return () => {
			throw error;
		};
	}
}

/**
 * A memory of one kind of question: the first asking of a `key` for an `owner` runs `ask`, and
 * every later one is given what that one gave. A promise is kept as it is, so those who ask
 * while it is on its way wait for the one answer.
 */
export function onceEach<T>(): (owner: object, key: string, ask: () => T) => T {
	const kept = new WeakMap<object, Map<string, () => T>>();
	return (owner, key, ask) => {
		const answers = kept.get(owner) ?? new Map<string, () => T>();
		kept.set(owner, answers);
		const answer = answers.get(key) ?? settled(ask);
		answers.set(key, answer);
		return answer();
	};
}

/**
 * A memory of what is read whole or in part: once `of` was read whole, every later asking is
 * given that, a part of it too. A part read by itself is not kept, since it says nothing of the
 * rest.
 */
export function onceWhole<Subject, T>(): (
	owner: object,
	asked: { of: Subject; part: boolean },
	ask: () => T,
) => T {
	const kept = new WeakMap<object, Map<Subject, T>>();
	return (owner, { of, part }, ask) => {
		const wholes = kept.get(owner) ?? new Map<Subject, T>();
		const whole = wholes.get(of);
		if (whole !== undefined) return whole;
		const answer = ask();
		if (!part) kept.set(owner, wholes.set(of, answer));
		return answer;
	};
}

/** The owner that a request's or a viewer's answers hang on now. */
const standing = new WeakMap<object, object>();

/** What the answers of `whose` (a call's request, or its viewer) are kept by, until `startOver`. */
export function answersOf(whose: object): object {
	const owner = standing.get(whose) ?? {};
	standing.set(whose, owner);
	return owner;
}

/** Lets go of every answer of `whose`: each is asked again from here. */
export function startOver(whose: object): void {
	standing.delete(whose);
}
