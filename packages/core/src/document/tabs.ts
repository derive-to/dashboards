import { withoutWidgets } from "./ext";
import { compact, packInto } from "./layout";
import { type Outcome, ok, refuse } from "./outcome";
import type { CommandBody, Doc, LayoutItem } from "./types";

type TabCommand = Extract<CommandBody, { type: `tab.${string}` }>;

const clampIndex = (n: number, length: number) => Math.min(Math.max(Math.trunc(n), 0), length);

function addTab(doc: Doc, c: Extract<TabCommand, { type: "tab.add" }>): Outcome {
	if (doc.tabs.some((t) => t.id === c.id))
		return refuse("TAB_EXISTS", `There is already a tab "${c.id}".`);
	if (c.title.trim() === "") return refuse("TITLE_EMPTY", "A tab needs a title.");
	const at = clampIndex(c.at ?? doc.tabs.length, doc.tabs.length);
	const tab = { id: c.id, title: c.title, layout: [] };
	return ok({ ...doc, tabs: [...doc.tabs.slice(0, at), tab, ...doc.tabs.slice(at)] });
}

function updateTab(doc: Doc, c: Extract<TabCommand, { type: "tab.update" }>): Outcome {
	if (!doc.tabs.some((t) => t.id === c.id))
		return refuse("TAB_UNKNOWN", `There is no tab "${c.id}".`);
	if (c.title.trim() === "") return refuse("TITLE_EMPTY", "A tab needs a title.");
	return ok({ ...doc, tabs: doc.tabs.map((t) => (t.id === c.id ? { ...t, title: c.title } : t)) });
}

function moveTab(doc: Doc, c: Extract<TabCommand, { type: "tab.move" }>): Outcome {
	const tab = doc.tabs.find((t) => t.id === c.id);
	if (tab === undefined) return refuse("TAB_UNKNOWN", `There is no tab "${c.id}".`);
	const rest = doc.tabs.filter((t) => t.id !== c.id);
	const to = clampIndex(c.to, rest.length);
	return ok({ ...doc, tabs: [...rest.slice(0, to), tab, ...rest.slice(to)] });
}

/** Removing a tab removes the widgets on it, so none is left on no tab. */
function removeTab(doc: Doc, id: string): Outcome {
	const tab = doc.tabs.find((t) => t.id === id);
	if (tab === undefined) return refuse("TAB_UNKNOWN", `There is no tab "${id}".`);
	if (doc.tabs.length === 1) return refuse("TAB_LAST", "A dashboard needs at least one tab.");
	const gone = new Set(tab.layout.map((i) => i.widget));
	const widgets = Object.fromEntries(Object.entries(doc.widgets).filter(([w]) => !gone.has(w)));
	const tabs = doc.tabs.filter((t) => t.id !== id);
	return ok(withoutWidgets({ ...doc, tabs, widgets }, [...gone]));
}

/** The items for widgets the document has, each widget once, in the order given. */
function placeable(doc: Doc, layout: readonly LayoutItem[]): LayoutItem[] {
	const seen = new Set<string>();
	return layout.filter(({ widget }) => {
		if (!Object.hasOwn(doc.widgets, widget) || seen.has(widget)) return false;
		seen.add(widget);
		return true;
	});
}

/** Items put at their places, any that would cover another moved below it, in the order given. */
function inOrder(fixed: readonly LayoutItem[], items: readonly LayoutItem[]): LayoutItem[] {
	const placed = new Map(packInto(fixed, items).map((item) => [item.widget, item]));
	return [...fixed, ...items].map((item) => placed.get(item.widget) ?? item);
}

/**
 * A tab's layout with some of its items put where a command names them and the rest left where
 * they are, or below what now covers them. Its list keeps its order, unless all of it was named.
 */
function arranged(was: readonly LayoutItem[], named: LayoutItem[], rest: LayoutItem[]) {
	const next = inOrder(inOrder([], named), rest);
	if (rest.length === 0) return next;
	const place = new Map(was.map((item, i) => [item.widget, i]));
	const at = (item: LayoutItem) => place.get(item.widget) ?? was.length;
	return next.toSorted((a, b) => at(a) - at(b));
}

function arrangeTab(doc: Doc, c: Extract<TabCommand, { type: "tab.arrange" }>): Outcome {
	if (!doc.tabs.some((t) => t.id === c.id))
		return refuse("TAB_UNKNOWN", `There is no tab "${c.id}".`);
	const named = placeable(doc, c.layout);
	const here = new Set(named.map((item) => item.widget));
	const tabs = doc.tabs.map((tab) => {
		const rest = tab.layout.filter((item) => !here.has(item.widget));
		if (tab.id === c.id) return { ...tab, layout: arranged(tab.layout, named, rest) };
		// A tab a widget left closes up, as when one is moved off it.
		return rest.length === tab.layout.length ? tab : { ...tab, layout: compact(rest) };
	});
	return ok({ ...doc, tabs });
}

/** Applies one tab command. Pure, like every command. */
export function reduceTab(doc: Doc, command: TabCommand): Outcome {
	switch (command.type) {
		case "tab.add":
			return addTab(doc, command);
		case "tab.update":
			return updateTab(doc, command);
		case "tab.move":
			return moveTab(doc, command);
		case "tab.remove":
			return removeTab(doc, command.id);
		case "tab.arrange":
			return arrangeTab(doc, command);
	}
}

export const isTabCommand = (c: CommandBody): c is TabCommand => c.type.startsWith("tab.");
