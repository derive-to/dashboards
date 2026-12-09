// One send of a provider's queued reads: the groups (`combine`), one call for them (`answerMany`)
// or one call each (`answer`), each member's own answer checked and cut out, and, when a group of
// more than one fails in any way, each of its reads asked once alone. Pure of timers and the
// clock: the runtime gives each read its own bounded attempt and the group calls, and owns the
// queue, the wait, close and abort (`read-batch.ts`).

import type { Model } from "../../model/types";
import type { ReadContext } from "../custom/request";
import { checkCombined, type Group, memberAnswer, planReads } from "./combine";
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

/**
 * Each member's own answer out of a group's, every member checked before any is given: a member
 * whose cells do not read fails the group, never its mates alone.
 */
function split(group: Group, entries: readonly DispatchEntry[], answer: unknown): ProviderAnswer[] {
	checkCombined(answer, group.read);
	return group.members.map((member) => {
		const entry = entries[member.at];
		if (entry === undefined) throw new Error("A member has no read.");
		const own = memberAnswer(answer, entry.read, member);
		checkProviderAnswer(entry.model, entry.read, own);
		return own;
	});
}

/**
 * What a combined group's answer gives each member, in member order: its own answer, or, on any
 * failure of the group (the call, its shape, any member's cells), each member asked once alone.
 */
function settleGroup(
	group: Group,
	entries: readonly DispatchEntry[],
	answered: Promise<unknown>,
	at: DispatchAt,
): Promise<ProviderAnswer>[] {
	const own = answered.then((answer) => split(group, entries, answer));
	return group.members.map((member, i) => {
		const entry = entries[member.at];
		if (entry === undefined) return Promise.reject(new Error("A member has no read."));
		return own.then(
			(answers) => answers[i] ?? Promise.reject(new Error("A member has no answer.")),
			(error: unknown) => alone(entry, error, at),
		);
	});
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

/** The lone read of a group, when it is one. */
function loneOf(group: Group, entries: readonly DispatchEntry[]) {
	const [only] = group.members;
	const entry = only === undefined ? undefined : entries[only.at];
	return group.members.length === 1 && only !== undefined && entry !== undefined
		? { at: only.at, entry }
		: undefined;
}

type Sent = { group: Group; results: Promise<ProviderAnswer>[] };

/**
 * Every group's read in one `many` call. A whole call that fails asks every read of it once
 * alone, a lone one too; a slot that fails fails a lone read as itself, and a merged group's
 * reads are asked alone.
 */
function sendMany(
	groups: readonly Group[],
	entries: readonly DispatchEntry[],
	many: NonNullable<DispatchCalls["many"]>,
	at: DispatchAt,
): Sent[] {
	const sent = safely(() => many(groups.map((g) => g.read))).then((answers) => {
		// A host's value, checked as one: a list of one entry per read, or the call failed.
		const list: unknown = answers;
		if (!Array.isArray(list) || list.length !== groups.length)
			throw new Error(
				`The provider's answerMany gave ${Array.isArray(list) ? list.length : "no list of"} answers for ${groups.length} reads.`,
			);
		return answers;
	});
	const whole = sent.then(
		() => null,
		(error: unknown) => ({ error }),
	);
	return groups.map((group, g) => {
		const answered = sent.then((answers) => slotOf(answers, g));
		const lone = loneOf(group, entries);
		if (lone === undefined) return { group, results: settleGroup(group, entries, answered, at) };
		const result = answered.then(
			// A lone read's own slot is checked here, as its own: refused alone, never asked again.
			(answer) => checkedAlone(lone.entry, answer),
			async (error: unknown) => {
				const failed = await whole;
				if (failed === null) throw error;
				return alone(lone.entry, failed.error, at);
			},
		);
		return { group, results: [result] };
	});
}

/** Each group in a call of its own: a lone read as its own attempt, a merged one through `one`. */
function sendEach(
	groups: readonly Group[],
	entries: readonly DispatchEntry[],
	one: DispatchCalls["one"],
	at: DispatchAt,
): Sent[] {
	return groups.map((group) => {
		const lone = loneOf(group, entries);
		if (lone !== undefined) return { group, results: [safely(lone.entry.attempt)] };
		return {
			group,
			results: settleGroup(
				group,
				entries,
				safely(() => one(group.read)),
				at,
			),
		};
	});
}

/**
 * Sends `entries` and gives one promise per entry, in order, each settling on its own: a read's
 * answer never waits for another's rerun. A group of one with only `one` runs as its own
 * `attempt`, under its own deadline.
 */
export function dispatch(
	entries: readonly DispatchEntry[],
	calls: DispatchCalls,
	at: DispatchAt,
): Promise<ProviderAnswer>[] {
	if (entries.length === 0) return [];
	const reads = entries.map((e) => e.read);
	const groups: Group[] = calls.combines
		? planReads(reads)
		: reads.map((read, i) => ({ read, members: [{ at: i, columns: [] }] }));
	const sent =
		calls.many === undefined
			? sendEach(groups, entries, calls.one, at)
			: sendMany(groups, entries, calls.many, at);
	const results: Promise<ProviderAnswer>[] = [];
	for (const { group, results: own } of sent)
		for (const [i, member] of group.members.entries()) {
			const result = own[i];
			if (result !== undefined) results[member.at] = result;
		}
	// A read nobody waits for any more (its caller stopped) must not leave a rejection unseen.
	for (const result of results) result.catch(() => null);
	return results;
}
