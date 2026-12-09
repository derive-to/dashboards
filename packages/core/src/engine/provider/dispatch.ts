// One send of a provider's queued reads: the groups (`combine`), one call for them (`answerMany`)
// or one call each (`answer`), each member's own answer checked and cut out, and, when a group of
// more than one fails in any way, each of its reads asked once alone. Pure of timers and the
// clock: the runtime gives each read its own bounded attempt and the group calls, and owns the
// queue, the wait, close and abort (`read-batch.ts`).

import type { Model } from "../../model/types";
import type { ReadContext } from "../custom/request";
import { checkCombined, type Group, type Member, memberAnswer, planReads } from "./combine";
import type { ProviderAnswer, ProviderRead } from "./request";
import { checkProviderAnswer, isStop } from "./run";

/**
 * One queued read: the read, the model it was made with (a label read's is the drill model),
 * and `attempt`, the read asked alone through `answer` under its own deadline and signal.
 */
export type DispatchEntry = {
	read: ProviderRead;
	model: Model;
	attempt: () => Promise<ProviderAnswer>;
};

/**
 * How the group calls go: `combines` plans groups; `many` sends every group's read in one call
 * (DataLoader's contract: same length and order, an `Error` at a slot fails that slot); `one`
 * sends one read. Both run under the send's own context.
 */
export type DispatchCalls = {
	combines: boolean;
	one: (read: ProviderRead) => Promise<ProviderAnswer>;
	many?: (reads: readonly ProviderRead[]) => Promise<readonly (ProviderAnswer | Error)[]>;
};

/** `signal`: the batch's. `fallback`: whether a failed group's reads are asked again alone. */
export type DispatchAt = Pick<ReadContext, "signal"> & { fallback: boolean };

/** A call that may throw before it returns a promise, as a promise that rejects instead. */
function safely<T>(run: () => Promise<T>): Promise<T> {
	return Promise.resolve().then(run);
}

/** A failed group's read: asked once alone, unless the failure was a stop or fallback is off. */
function alone(entry: DispatchEntry, error: unknown, at: DispatchAt): Promise<ProviderAnswer> {
	return Promise.resolve().then(() => {
		if (!at.fallback || isStop(error, at)) throw error;
		return entry.attempt();
	});
}

type Planned<E extends DispatchEntry> = Group<E>;

/** One entry and its read's result. */
export type Dispatched<E extends DispatchEntry = DispatchEntry> = {
	entry: E;
	result: Promise<ProviderAnswer>;
};

/** One read's result, at its place in the list. */
type Placed<E extends DispatchEntry> = Dispatched<E> & { slot: number };

/**
 * A combined group's answer, once every member's cells read: a member whose cells do not read
 * fails the group, never its mates alone.
 */
function checked<E extends DispatchEntry>(group: Planned<E>, answer: unknown): ProviderAnswer {
	checkCombined(answer, group.read);
	for (const member of group.members)
		checkProviderAnswer(
			member.item.model,
			member.item.read,
			memberAnswer(answer, member.item.read, member),
		);
	return answer;
}

/**
 * What a combined group's answer gives each member: its own answer, or, on any failure of the
 * group (the call, its shape, any member's cells), each member asked once alone.
 */
function settleGroup<E extends DispatchEntry>(
	group: Planned<E>,
	answered: Promise<unknown>,
	at: DispatchAt,
): Placed<E>[] {
	const whole = answered.then((answer) => checked(group, answer));
	return group.members.map((member) => ({
		slot: member.at,
		entry: member.item,
		result: whole.then(
			(answer) => memberAnswer(answer, member.item.read, member),
			(error: unknown) => alone(member.item, error, at),
		),
	}));
}

/** A slot of a `many` call: its answer, or its `Error` as a rejection. */
function slotOf(answers: readonly (ProviderAnswer | Error)[], i: number): Promise<unknown> {
	const slot = answers[i];
	return slot instanceof Error ? Promise.reject(slot) : Promise.resolve(slot);
}

/** A lone read's answer, checked as the library reads it: refused alone with `ANSWER_INVALID`. */
function checkedAlone(entry: DispatchEntry, answer: unknown): ProviderAnswer {
	checkProviderAnswer(entry.model, entry.read, answer);
	// Checked above: an object with every level the read asked for, each cell as it reads.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return answer as ProviderAnswer;
}

/** The only member of a group of one. */
const loneOf = <E extends DispatchEntry>(group: Planned<E>): Member<E> | undefined =>
	group.members.length === 1 ? group.members[0] : undefined;

/**
 * Every group's read in one `many` call. A whole call that fails asks every read of it once
 * alone, a lone one too; a slot that fails fails a lone read as itself, and a merged group's
 * reads are asked alone.
 */
function sendMany<E extends DispatchEntry>(
	groups: readonly Planned<E>[],
	many: NonNullable<DispatchCalls["many"]>,
	at: DispatchAt,
): Placed<E>[] {
	const sent = safely(() => many(groups.map((g) => g.read))).then((answers) => {
		// A host's value, checked as one: a list of one entry per read, or the call failed.
		const list: unknown = answers;
		if (!Array.isArray(list))
			throw new TypeError("The provider's answerMany gave no list of answers.");
		if (list.length !== groups.length)
			throw new Error(
				`The provider's answerMany gave ${String(list.length)} answers for ${String(groups.length)} reads.`,
			);
		return answers;
	});
	const whole = sent.then(
		() => null,
		(error: unknown) => ({ error }),
	);
	return groups.flatMap((group, g) => {
		const answered = sent.then((answers) => slotOf(answers, g));
		const lone = loneOf(group);
		if (lone === undefined) return settleGroup(group, answered, at);
		const result = answered.then(
			// A lone read's own slot is checked here, as its own: refused alone, never asked again.
			(answer) => checkedAlone(lone.item, answer),
			async (error: unknown) => {
				const failed = await whole;
				if (failed === null) throw error;
				return alone(lone.item, failed.error, at);
			},
		);
		return [{ slot: lone.at, entry: lone.item, result }];
	});
}

/** Each group in a call of its own: a lone read as its own attempt, a merged one through `one`. */
function sendEach<E extends DispatchEntry>(
	groups: readonly Planned<E>[],
	one: DispatchCalls["one"],
	at: DispatchAt,
): Placed<E>[] {
	return groups.flatMap((group) => {
		const lone = loneOf(group);
		if (lone !== undefined)
			return [{ slot: lone.at, entry: lone.item, result: safely(lone.item.attempt) }];
		return settleGroup(
			group,
			safely(() => one(group.read)),
			at,
		);
	});
}

/**
 * Sends `entries` and gives each, in order, with its read's result, each settling on its own: a
 * read's answer never waits for another's rerun. A group of one with only `one` runs as its own
 * `attempt`, under its own deadline. No entries, no call. Each result may reject: the caller
 * handles every one, also of a read nobody waits for any more.
 */
export function dispatch<E extends DispatchEntry>(
	entries: readonly E[],
	calls: DispatchCalls,
	at: DispatchAt,
): Dispatched<E>[] {
	if (entries.length === 0) return [];
	const groups = planReads(entries, { apart: !calls.combines });
	const placed =
		calls.many === undefined ? sendEach(groups, calls.one, at) : sendMany(groups, calls.many, at);
	const sent: Dispatched<E>[] = [];
	for (const { slot, entry, result } of placed) sent[slot] = { entry, result };
	return sent;
}
