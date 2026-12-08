import type { DateRange, Grain, StoredQuery } from "@derive-to/dashboards-core";
import type { BuilderState } from "../builder/base";
import { type Child, type Condition, type GroupMode, treeOf } from "../builder/filter-tree";
import { entryLabelOf, fieldIn, inSentence, type Meta } from "../builder/labels";
import { fieldOptions } from "../builder/options";

// Explore's question as one sentence: "Show [Save rate] [by week] over the [last 90 days] split
// by [offer type]", then "Only [Org is Gable Orchard] [+ Filter]". The page draws these parts in
// this order and nothing else, so the order is fixed here (a host translates the words, not the
// order). Each part that can change is a pick, which names what it stands for.

/** What a pick of the sentence changes. */
type Role = "measure" | "grain" | "range" | "split" | "filter" | "add-filter";

/** A part that can change: its role, its words, and the entry, grain or filter node it stands for. */
export type SentencePick = {
	kind: "pick";
	role: Role;
	text: string;
	/** The measure's or group's id, the grain ("total" for none), or the filter node's id. */
	of?: string;
	/** A slot with nothing in it yet: "a number", "nothing". */
	empty?: true;
};

export type Part = { kind: "word"; text: string } | SentencePick;

/** The words the sentence is made of: the host's, in `messages`. */
export type SentenceWords = {
	show: string;
	and: string;
	aNumber: string;
	/** A number that has a filter of its own, given its label: "Tasks (filtered)". */
	filtered: (label: string) => string;
	inTotal: string;
	byGrain: (grain: Grain) => string;
	/** The word before the dates, which goes with them: "over the", "from"; "" for none. */
	rangeLead: (range: DateRange) => string;
	/** The dates as the kit writes a range, in the sentence's case. */
	rangeText: (range: DateRange) => string;
	splitBy: string;
	nothing: string;
	only: string;
	/** The button that adds a condition: "+ Filter". */
	addFilter: string;
	/** A condition as the builder writes one: "Status is Done". */
	condition: (c: Condition) => string;
	/** A group in a few words: "Any of 3 conditions". */
	group: (mode: GroupMode, count: number) => string;
	/** A part the builder keeps as written. */
	kept: string;
};

const word = (text: string): Part => ({ kind: "word", text });

/** Parts with the word between each two: "[A] and [B] and [C]". */
const joined = (parts: readonly Part[], between: string): Part[] =>
	parts.flatMap((p, i) => (i === 0 ? [p] : [word(between), p]));

function measures(query: StoredQuery, meta: Meta, words: SentenceWords): Part[] {
	// A number with a filter of its own says so, as the builder's row of it does: its label
	// alone would name a wider number than the one drawn.
	const named = (id: string, sliced: boolean) => {
		const label = entryLabelOf(meta, query, id);
		return sliced ? words.filtered(label) : label;
	};
	const picks = query.measures.map(
		(m): Part => ({
			kind: "pick",
			role: "measure",
			text: named(m.id, m.filter !== undefined),
			of: m.id,
		}),
	);
	return joined(picks, words.and);
}

/** The grain, the word before the dates and the dates; nothing for a query without time. */
function dates(query: StoredQuery, words: SentenceWords): Part[] {
	const time = query.time;
	if (time === undefined) return [];
	const grain = time.grain;
	const lead = words.rangeLead(time.range);
	return [
		{
			kind: "pick",
			role: "grain",
			text: grain === undefined ? words.inTotal : words.byGrain(grain),
			of: grain ?? "total",
		},
		...(lead === "" ? [] : [word(lead)]),
		{ kind: "pick", role: "range", text: words.rangeText(time.range) },
	];
}

/** "split by" and its groups, or its empty slot; nothing on a source with no field to group by. */
function split(query: StoredQuery, meta: Meta, words: SentenceWords): Part[] {
	const groups = query.dimensions ?? [];
	if (groups.length === 0 && fieldOptions(meta, query.source, "group").length === 0) return [];
	const picks = groups.map(
		(d): Part => ({
			kind: "pick",
			role: "split",
			text: inSentence(entryLabelOf(meta, query, d.id).replace(" › ", " ")),
			of: d.id,
		}),
	);
	const slot: Part = { kind: "pick", role: "split", text: words.nothing, empty: true };
	return [word(words.splitBy), ...(picks.length === 0 ? [slot] : joined(picks, words.and))];
}

/**
 * One part at the top of the filter, as a pick. A condition on a field the viewer's listing
 * does not hold (one a host keeps out of it, or any until the listing has loaded) has no name
 * to show, so it reads as kept, never as a raw id and value: the builder's own rule.
 */
function filterPick(child: Child, meta: Meta, words: SentenceWords): Part {
	if (child.kind === "condition") {
		const known = fieldIn(meta, child.node.member) !== undefined;
		const text = known ? words.condition(child.node) : words.kept;
		return { kind: "pick", role: "filter", text, of: child.node.id };
	}
	if (child.kind === "group")
		return {
			kind: "pick",
			role: "filter",
			text: words.group(child.mode, child.conditions.length),
			of: child.id,
		};
	return { kind: "pick", role: "filter", text: words.kept, of: child.node.id };
}

/**
 * The filter line: "Only", each part at its top, then + Filter. A top that matches any of
 * several parts reads as one pick for the whole, which opens the full editor: "Only [a] [b]"
 * would say both must hold.
 */
function filterLine(query: StoredQuery, meta: Meta, words: SentenceWords): Part[] {
	const tree = treeOf(query.filters);
	const add: Part = { kind: "pick", role: "add-filter", text: words.addFilter };
	if (tree.children.length === 0) return [add];
	const whole: Part = {
		kind: "pick",
		role: "filter",
		text: words.group("any", tree.children.length),
		of: query.filters?.id ?? "filters",
	};
	const picks =
		tree.mode === "any" && tree.children.length > 1
			? [whole]
			: tree.children.map((c) => filterPick(c, meta, words));
	return [word(words.only), ...picks, add];
}

/**
 * The question as a sentence, in two lines: what is shown (its number, grain, dates and split)
 * and what it is narrowed to (its filter). Before a question: "Show" and an empty slot.
 */
export function sentenceOf(
	state: BuilderState,
	meta: Meta,
	words: SentenceWords,
): { question: Part[]; filters: Part[] } {
	const query = state.query;
	if (query === undefined)
		return {
			question: [
				word(words.show),
				{ kind: "pick", role: "measure", text: words.aNumber, empty: true },
			],
			filters: [],
		};
	return {
		question: [
			word(words.show),
			...measures(query, meta, words),
			...dates(query, words),
			...split(query, meta, words),
		],
		filters: filterLine(query, meta, words),
	};
}
