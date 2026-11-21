import type { CommandBody, Doc, Tab } from "@derive-to/dashboards-core";

// The tab commands the strip sends, built from what the person did. Core decides whether each
// applies; these only say what was asked, and leave out what would change nothing.

/** A fresh tab id: "t" and eight characters of a UUID, as a new widget's id is made. */
export const newTabId = () => `t${crypto.randomUUID().slice(0, 8)}`;

/** The first of "New tab", "New tab 2", "New tab 3"… that no tab is called yet. */
export function freeTitle(doc: Doc, name: (n: number) => string): string {
	const taken = new Set(doc.tabs.map((tab) => tab.title));
	let n = 1;
	while (taken.has(name(n))) n += 1;
	return name(n);
}

/** A new tab after the last one. */
export const addTab = (id: string, title: string): CommandBody => ({ type: "tab.add", id, title });

/** A new name for a tab, or nothing for a name that is empty or unchanged. */
export function renameTab(tab: Tab, text: string): CommandBody | undefined {
	const title = text.trim();
	return title === "" || title === tab.title
		? undefined
		: { type: "tab.update", id: tab.id, title };
}

/**
 * Why a name typed for a tab cannot be kept: it is empty, or another tab has it, which would
 * leave two tabs and their menus reading the same. A tab's own name is no problem.
 */
export function nameProblem(doc: Doc, tab: Tab, text: string): "empty" | "taken" | undefined {
	const title = text.trim();
	if (title === "") return "empty";
	return doc.tabs.some((other) => other.id !== tab.id && other.title === title)
		? "taken"
		: undefined;
}

/** One place left (-1) or right (1), or nothing at an end. */
export function moveTab(doc: Doc, id: string, way: -1 | 1): CommandBody | undefined {
	const at = doc.tabs.findIndex((tab) => tab.id === id);
	const to = at + way;
	return at === -1 || to < 0 || to >= doc.tabs.length ? undefined : { type: "tab.move", id, to };
}

/** Removing a tab, or nothing for the only one: a dashboard keeps at least one. */
export const removeTab = (doc: Doc, id: string): CommandBody | undefined =>
	doc.tabs.length < 2 ? undefined : { type: "tab.remove", id };

/** The tab to show once `id` is gone: the one before it, or the next when it was first. */
export function neighbourOf(doc: Doc, id: string): Tab | undefined {
	const at = doc.tabs.findIndex((tab) => tab.id === id);
	return doc.tabs[at - 1] ?? doc.tabs[at + 1];
}
