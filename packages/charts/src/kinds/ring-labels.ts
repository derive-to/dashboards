import { exactText, type Reading } from "../data/digits";
import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { fitOrNone, fitText, wholeOf } from "../text/measure";
import { TEXT } from "../theme";
import type { Thing } from "./ring-graph";

// How a thing on a ring is written beside its piece: its name, cut to its column where it must
// be, and an amount as a reader reads it. An Other that holds things says how many, so its name
// is written whole; where that has no room it gives way to its shorter name (the host's own, or
// the word for Other alone) and keeps the whole of it to read, never a count cut in half.

/** What a name is written with: the host's word for Other, and the room's text measurer. */
type Naming = { rule: { words: Pick<AllWords, "other"> }; env: Env };

/** An amount as written, with every digit it was given; at least that, in the host's words, when a link of it had no value. */
export function amountOf(
	one: Reading,
	open: boolean,
	at: { measure: Measure; words: Pick<AllWords, "atLeast"> },
): string {
	const text = exactText(one.value, one.digits, at.measure);
	return open ? at.words.atLeast(text) : text;
}

/** A text in a room: whole, else cut with the whole of it kept, else none. */
function cutIn(text: string, room: number, env: Env): { text: string; full?: string } | undefined {
	const cut = fitOrNone(text, { width: room, font: TEXT.name, measure: env.measure });
	return cut === undefined ? undefined : { text: cut, ...wholeOf(cut, text) };
}

/** The least room a text can be written in: its shortest cut, or the whole of it when that is narrower. */
function leastOf(text: string, env: Env): number {
	const cut = fitText(text, 0, TEXT.name, env.measure);
	return Math.min(env.measure(text, TEXT.name), env.measure(cut, TEXT.name));
}

/** The least room a thing's name can be written in. */
export function leastName(thing: Thing, at: Naming): number {
	if (thing.holds.length === 0) return leastOf(thing.label, at.env);
	const whole = at.env.measure(thing.label, TEXT.name);
	const short =
		thing.own === undefined
			? at.env.measure(at.rule.words.other, TEXT.name)
			: leastOf(thing.own, at.env);
	return Math.min(whole, short);
}

/**
 * A thing's name in a room: whole where it fits, else cut. An Other that holds things is whole,
 * or else its shorter name (the host's own, cut where it must be; the word for Other, whole),
 * with the name that says how many kept to read. None where even that has no room.
 */
export function nameIn(
	thing: Thing,
	room: number,
	at: Naming,
): { text: string; full?: string } | undefined {
	const whole = cutIn(thing.label, room, at.env);
	if (thing.holds.length === 0 || (whole !== undefined && whole.full === undefined)) return whole;
	const short = cutIn(thing.own ?? at.rule.words.other, room, at.env);
	if (short === undefined || (thing.own === undefined && short.full !== undefined))
		return undefined;
	return { text: short.text, full: thing.label };
}
