import { canonical } from "../value/canonical";
import { commandsBetween } from "./between";
import { isRecord } from "./display";
import { normalDoc } from "./normal";
import type { CommandBody, Doc, WidgetId } from "./types";

/**
 * What two people changed from the same document. A document is read as a set of named values
 * (`["widgets", "a", "title"]`, `["scope", "dateRange"]`), so what each person changed is the
 * names whose value differs, and a clash is one name both gave a value of their own.
 */

/** The name of one value on a document: the keys that lead to it, a list's entry by its id. */
export type At = readonly string[];

/** A value both changed, each their own way: a person picks which one stays. */
export type Clash = {
	at: At;
	/** What it was before either changed it; undefined when it was not there. */
	was: unknown;
	yours: unknown;
	theirs: unknown;
	/** The widget it belongs to and its title, when it is a widget's. */
	widget?: { id: WidgetId; title: string };
};

type Values = Map<string, { at: At; value: unknown }>;

/** Whether a map at a place is one value, not a value to each of its entries. */
type Whole = (at: At) => boolean;

/** A record's values by key, and a map's in it by entry: what one edit can name (`RecordEdit`). */
function entries(at: At, record: object, whole: Whole): [At, unknown][] {
	return Object.entries(record).flatMap(([key, value]: [string, unknown]): [At, unknown][] =>
		isRecord(value) && !whole([...at, key])
			? Object.entries(value).map(([name, inner]) => [[...at, key, name], inner])
			: [[[...at, key], value]],
	);
}

/** The named values of a widget. Its place is not one: a layout is laid out again on the newer one. */
function widgetValues(doc: Doc, id: WidgetId, whole: Whole): [At, unknown][] {
	const widget = doc.widgets[id];
	if (widget === undefined) return [];
	const at = ["widgets", id];
	return [
		[[...at, "title"], widget.title],
		[[...at, "kind"], widget.kind],
		[[...at, "description"], widget.description],
		...entries([...at, "display"], widget.display ?? {}, whole),
		// A query is one value: two halves of two people's questions are neither's question.
		...Object.entries(widget.queries).map(([name, query]): [At, unknown] => [
			[...at, "queries", name],
			query,
		]),
	];
}

function valuesOf(doc: Doc, whole: Whole): Values {
	const all: [At, unknown][] = [
		[["meta", "title"], doc.meta.title],
		[["meta", "description"], doc.meta.description],
		...doc.tabs.map((tab): [At, unknown] => [["tabs", tab.id, "title"], tab.title]),
		...Object.keys(doc.widgets).flatMap((id) => widgetValues(doc, id, whole)),
		...doc.controls.map((control): [At, unknown] => [["controls", control.id], control]),
		...Object.entries(doc.scope.bySource).map(([source, filter]): [At, unknown] => [
			["scope", "bySource", source],
			filter,
		]),
		[["scope", "dateRange"], doc.scope.dateRange],
		[["scope", "timezone"], doc.scope.timezone],
		...(doc.scope.lock ?? []).map((entry): [At, unknown] => [["scope", "lock", entry.id], entry]),
		...Object.entries(doc.ext ?? {}).flatMap(([app, slice]) => entries(["ext", app], slice, whole)),
	];
	return new Map(
		all.flatMap(([at, value]) => (value === undefined ? [] : [[canonical(at), { at, value }]])),
	);
}

/**
 * The maps that are one value here: one that someone made something else, or took out, is not a
 * place another person's edit of an entry can go.
 */
function wholeIn(docs: readonly [Doc, Doc, Doc]): Whole {
	const [base, ...edited] = docs.map((doc) => valuesOf(doc, () => true));
	return (at) => {
		const key = canonical(at);
		const was = base?.get(key)?.value;
		const now = edited.map((values) => values.get(key)?.value);
		if (was !== undefined && now.includes(undefined)) return true;
		return [was, ...now].some((value) => value !== undefined && !isRecord(value));
	};
}

/** Whether two values are one: null is a value of its own, never the same as not being there. */
const same = (a: unknown, b: unknown) =>
	a === undefined || b === undefined ? a === b : canonical(a) === canonical(b);

/** Whether the widget or tab a value is of is still in a document; any other value has its place always. */
function stands(doc: Doc, [part, id = "", name, about]: At): boolean {
	if (part === "widgets") return Object.hasOwn(doc.widgets, id);
	// What an app keeps about a widget goes when the widget does (`withoutWidgets`).
	if (part === "ext" && name === "widgets" && about !== undefined)
		return Object.hasOwn(doc.widgets, about);
	return part !== "tabs" || doc.tabs.some((tab) => tab.id === id);
}

/** The widget a value is of, by its title, where it is one's. */
function widgetAt(doc: Doc, [part, id = ""]: At): Pick<Clash, "widget"> {
	const widget = part === "widgets" ? doc.widgets[id] : undefined;
	return widget === undefined ? {} : { widget: { id, title: widget.title } };
}

/**
 * The values both changed from `base`, each to something else, in the order a reader meets them.
 * A widget or a tab one of them removed is not here: an edit to it is refused, or named as an
 * edit the removal takes with it (`Preview.refused`, `Preview.overlaps`).
 */
export function clashesOf(base: Doc, yours: Doc, theirs: Doc): Clash[] {
	const docs = [normalDoc(base), normalDoc(yours), normalDoc(theirs)] as const;
	const whole = wholeIn([...docs]);
	const read = (doc: Doc) => valuesOf(doc, whole);
	const [was, mine, other] = [read(docs[0]), read(docs[1]), read(docs[2])];
	const keys = new Set([...was.keys(), ...mine.keys(), ...other.keys()]);
	return [...keys].flatMap((key): Clash[] => {
		const three = [was.get(key), mine.get(key), other.get(key)] as const;
		const at = three.find((value) => value !== undefined)?.at;
		if (at === undefined || ![yours, theirs].every((doc) => stands(doc, at))) return [];
		const [b, m, t] = three.map((value) => value?.value);
		if (same(b, m) || same(b, t) || same(m, t)) return [];
		return [{ at, was: b, yours: m, theirs: t, ...widgetAt(theirs, at) }];
	});
}

/** A record with the value at a path set, or taken out when it is undefined. */
function put(
	record: Readonly<Record<string, unknown>>,
	at: At,
	value: unknown,
): Record<string, unknown> {
	const [key = "", ...rest] = at;
	const inner = Object.hasOwn(record, key) ? record[key] : undefined;
	const next = rest.length === 0 ? value : put(isRecord(inner) ? inner : {}, rest, value);
	const { [key]: _was, ...others } = record;
	return next === undefined ? others : { ...others, [key]: next };
}

/** A list with the entry of an id set, added or taken out. */
function putEntry<T extends { id: string }>(
	list: readonly T[],
	from: readonly T[],
	id: string,
): T[] {
	const entry = from.find((e) => e.id === id);
	if (entry === undefined) return list.filter((e) => e.id !== id);
	return list.some((e) => e.id === id)
		? list.map((e) => (e.id === id ? entry : e))
		: [...list, entry];
}

/** The document with a tab named as `from` names it. */
function takeTabTitle(doc: Doc, from: Doc, id: string): Doc {
	const title = from.tabs.find((tab) => tab.id === id)?.title;
	if (title === undefined) return doc;
	return { ...doc, tabs: doc.tabs.map((tab) => (tab.id === id ? { ...tab, title } : tab)) };
}

/** The document with one named value as `from` has it. */
function takeOne(doc: Doc, from: Doc, { at, theirs }: Clash): Doc {
	const [part, id = ""] = at;
	if (part === "controls") return { ...doc, controls: putEntry(doc.controls, from.controls, id) };
	if (part === "tabs") return takeTabTitle(doc, from, id);
	if (part === "scope" && id === "lock") {
		const lock = putEntry(doc.scope.lock ?? [], from.scope.lock ?? [], at[2] ?? "");
		return { ...doc, scope: { ...doc.scope, lock } };
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the value comes from the same place on another document
	return put(doc, at, theirs) as Doc;
}

/**
 * The commands that give a merged document the newer version's value for each clash a person
 * decided that way. The ones they kept their own for need none: the merge already has them.
 */
export function takeTheirs(merged: Doc, theirs: Doc, clashes: readonly Clash[]): CommandBody[] {
	const taken = clashes.reduce((doc, clash) => takeOne(doc, theirs, clash), merged);
	return commandsBetween(merged, taken);
}
