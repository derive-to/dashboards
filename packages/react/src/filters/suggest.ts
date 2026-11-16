// The Filter menu's rules: what typed words could mean, and which fields they find.
import { type Control, isValuePick, type Picks, type Primitive } from "@derive-to/dashboards-core";
import { relativeLabel } from "./days";
import {
	type DateControl,
	defaultFormat,
	type FilterControl,
	isNegative,
	isNone,
	nonePick,
	type RelativeRange,
	takesMany,
	valueOp,
	valuePick,
} from "./logic";

/** Words that find the date control in the menu, besides its label. */
export const DATE_WORDS = ["date", "dates", "when", "time", "range"];

export type Suggestion =
	| { kind: "value"; control: FilterControl; value: Primitive; negative: boolean }
	| { kind: "date"; control: DateControl; range: RelativeRange };

type Format = (c: Control, v: Primitive) => string;

export type SuggestInput = {
	filters: readonly FilterControl[];
	date?: DateControl | undefined;
	/** The values the bar has seen for each control, by id. */
	known: Readonly<Record<string, readonly Primitive[]>>;
	query: string;
	/** A value as words; defaults to the bar's. */
	format?: Format;
	/** A date preset as words, such as `messages.range`; defaults to English. */
	dateText?: (r: RelativeRange) => string;
	/** The words people type: "not" for is not, "is" to skip, and words that mean the date. */
	grammar?: Grammar;
};

/** The typed words the menu understands, in the host's language. */
export type Grammar = {
	not: readonly string[];
	skip: readonly string[];
	dates: readonly string[];
};

export const ENGLISH_GRAMMAR: Grammar = { not: ["not"], skip: ["is"], dates: DATE_WORDS };

const wordsOf = (s: string) => s.trim().toLowerCase().split(/\s+/u).filter(Boolean);

function dateSuggestions(
	date: DateControl,
	words: readonly string[],
	ask: { dateText: (r: RelativeRange) => string; grammar: Grammar },
): Suggestion[] {
	const { dateText, grammar } = ask;
	const label = date.label.toLowerCase();
	const rest = words.filter((w) => !grammar.dates.includes(w) && !label.startsWith(w));
	if (rest.length === 0) return [];
	return date.presets
		.filter((r) => {
			const text = dateText(r).toLowerCase();
			return rest.every((w) => text.includes(w));
		})
		.map((range) => ({ kind: "date", control: date, range }));
}

function valueSuggestions(
	control: FilterControl,
	values: readonly Primitive[],
	ask: { words: readonly string[]; negative: boolean; format: Format },
): Suggestion[] {
	// Words that name the field ("stat", "assignee team") leave the rest to match a value.
	const parts = wordsOf(control.label);
	const inLabel = (w: string) => parts.some((p) => p.startsWith(w));
	const valueWords = ask.words.some(inLabel) ? ask.words.filter((w) => !inLabel(w)) : ask.words;
	if (valueWords.length === 0) return [];
	// "is not" only where the control can say it.
	if (valueOp(control, ask.negative, 1) === undefined) return [];
	return values
		.filter((v) => v !== null || nonePick(control, ask.negative) !== undefined)
		.filter((v) => {
			const text = ask.format(control, v).toLowerCase();
			return valueWords.every((w) => text.includes(w));
		})
		.map((value) => ({ kind: "value", control, value, negative: ask.negative }));
}

/** What typed words could mean: "stat rev" → Status is Review, "last 90" → a date preset. */
export function suggest(input: SuggestInput): Suggestion[] {
	const { filters, date, known, query, format = defaultFormat } = input;
	const grammar = input.grammar ?? ENGLISH_GRAMMAR;
	const words = wordsOf(query);
	if (words.length === 0) return [];
	const ask = {
		words: words.filter((w) => !grammar.not.includes(w) && !grammar.skip.includes(w)),
		negative: words.some((w) => grammar.not.includes(w)),
		format,
	};
	const dateText = input.dateText ?? relativeLabel;
	return [
		...(date === undefined ? [] : dateSuggestions(date, words, { dateText, grammar })),
		...filters.flatMap((c) => valueSuggestions(c, known[c.id] ?? [], ask)),
	].slice(0, 6);
}

/**
 * Whether every typed word is in a control's label ("proj team" finds Project team), or, for the
 * date control, is a date word.
 */
export function fieldMatches(
	control: Control,
	query: string,
	dates: readonly string[] = DATE_WORDS,
): boolean {
	const label = control.label.toLowerCase();
	const dateWord = (w: string) =>
		control.kind === "date_range" && dates.some((d) => d.startsWith(w));
	return wordsOf(query).every((w) => label.includes(w) || dateWord(w));
}

/** The fields the menu offers for a query, the closest label first, else in declared order. */
export function matchingFields<C extends Control>(
	controls: readonly C[],
	query: string,
	dates: readonly string[] = DATE_WORDS,
): C[] {
	const q = query.trim().toLowerCase();
	const rank = (c: C) => {
		const label = c.label.toLowerCase();
		return label === q ? 0 : label.startsWith(q) ? 1 : 2;
	};
	return controls
		.filter((c) => fieldMatches(c, query, dates))
		.map((c, i) => ({ c, i, r: rank(c) }))
		.toSorted((x, y) => x.r - y.r || x.i - y.i)
		.map((x) => x.c);
}

/** The one pick the bar adds when a suggestion is chosen, merging into what is already picked. */
export function suggestionPick(s: Suggestion, picks: Picks): Picks[string] | undefined {
	if (s.kind === "date") return s.range;
	const own = picks[s.control.id];
	const had = isValuePick(own) ? own : undefined;
	if (s.value === null) return nonePick(s.control, s.negative) ?? had;
	// Several values only where the control takes several; else the new one replaces the old.
	const merge =
		had !== undefined &&
		!isNone(had) &&
		isNegative(had.op) === s.negative &&
		takesMany(s.control, s.negative);
	const values = merge ? [...new Set([...had.values, s.value])] : [s.value];
	return valuePick(s.control, s.negative, values) ?? had;
}
