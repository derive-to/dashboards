import { type CommandBody, type Doc, fold, type Tab } from "@derive-to/dashboards-core";

// The tab commands the strip sends, built from what the person did. Core decides whether each
// applies; these only say what was asked, and leave out what would change nothing.

/** A fresh tab id: "t" and eight characters of a UUID, as a new widget's id is made. */
export const newTabId = () => `t${crypto.randomUUID().slice(0, 8)}`;

/** Whether a name has anything to read: a letter, a number, a symbol or a mark of punctuation. */
const reads = (title: string) => /[\p{L}\p{N}\p{S}\p{P}]/u.test(title);

/**
 * A name as it is told from another: its letters in one form (NFC) and one case (core's `fold`),
 * the spaces round it apart. "Overview" and "overview" are read out the same, and so are the two
 * ways of writing an accented letter.
 */
const heard = (title: string) => fold(title.trim().normalize("NFC"));

/**
 * The first of "New tab", "New tab 2", "New tab 3"… that no tab is called yet. One more name
 * than there are tabs is enough to find a free one, so the search ends. Where the host's words
 * name every new tab alike (a translation that leaves the number out), the number is added to
 * the name, so the tab still gets one of its own.
 */
export function freeTitle(doc: Doc, name: (n: number) => string): string {
	const taken = new Set(doc.tabs.map((tab) => heard(tab.title)));
	const numbers = Array.from({ length: doc.tabs.length + 1 }, (_v, i) => i + 1);
	const free = (titles: readonly string[]) => titles.find((title) => !taken.has(heard(title)));
	const numbered = numbers.map((n) => `${name(1)} ${String(n + 1)}`);
	return free(numbers.map((n) => name(n))) ?? free(numbered) ?? name(1);
}

/** A new tab after the last one. */
export const addTab = (id: string, title: string): CommandBody => ({ type: "tab.add", id, title });

/**
 * A new name for a tab, in one form of its letters (NFC), or nothing for a name that is empty,
 * that has nothing to read (spaces of no width), or that is unchanged.
 */
export function renameTab(tab: Tab, text: string): CommandBody | undefined {
	const title = text.trim().normalize("NFC");
	return !reads(title) || title === tab.title
		? undefined
		: { type: "tab.update", id: tab.id, title };
}

/** Why a name cannot be kept: there is none, or another tab has it, named as that tab writes it. */
export type NameProblem = { why: "empty" } | { why: "taken"; title: string };

/**
 * Why a name typed for a tab cannot be kept: it is empty, or another tab has it, which would
 * leave two tabs and their menus reading the same. A tab's own name is no problem, in any case.
 */
export function nameProblem(doc: Doc, tab: Tab, text: string): NameProblem | undefined {
	if (!reads(text)) return { why: "empty" };
	const same = doc.tabs.find((other) => other.id !== tab.id && heard(other.title) === heard(text));
	return same === undefined ? undefined : { why: "taken", title: same.title };
}

/** A tab at the place `to`, or nothing where it stands there already or there is no such place. */
export function placeTab(doc: Doc, id: string, to: number): CommandBody | undefined {
	const at = doc.tabs.findIndex((tab) => tab.id === id);
	const stays = at === -1 || at === to || to < 0 || to >= doc.tabs.length;
	return stays ? undefined : { type: "tab.move", id, to };
}

/** One place left (-1) or right (1), or nothing at an end. */
export const moveTab = (doc: Doc, id: string, way: -1 | 1): CommandBody | undefined =>
	placeTab(doc, id, doc.tabs.findIndex((tab) => tab.id === id) + way);

/** Removing a tab, or nothing for the only one: a dashboard keeps at least one. */
export const removeTab = (doc: Doc, id: string): CommandBody | undefined =>
	doc.tabs.length < 2 ? undefined : { type: "tab.remove", id };

/** The tab to show once `id` is gone: the one before it, or the next when it was first. */
export function neighbourOf(doc: Doc, id: string): Tab | undefined {
	const at = doc.tabs.findIndex((tab) => tab.id === id);
	return doc.tabs[at - 1] ?? doc.tabs[at + 1];
}
