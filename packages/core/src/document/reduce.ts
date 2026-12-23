import { canonical } from "../value/canonical";
import { isControlCommand, reduceControl } from "./controls";
import { reduceExt, withoutWidgets } from "./ext";
import { compact, packInto, placeItem } from "./layout";
import { type Outcome, ok, refuse } from "./outcome";
import { editRecord } from "./record-edit";
import { isScopeCommand, reduceScope } from "./scope";
import { isTabCommand, reduceTab } from "./tabs";
import type { CommandBody, Doc, Widget, WidgetId } from "./types";

export type { Outcome } from "./outcome";

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
	return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
}

function setMeta(doc: Doc, c: Extract<CommandBody, { type: "meta.set" }>): Outcome {
	if (c.title === "") return refuse("TITLE_EMPTY", "A dashboard needs a title.");
	const title = c.title ?? doc.meta.title;
	const description = c.description ?? doc.meta.description ?? "";
	return ok({ ...doc, meta: description === "" ? { title } : { title, description } });
}

/** Adds a widget at a place on a tab; if that place is taken, it goes below what is there. */
function addWidget(doc: Doc, c: Extract<CommandBody, { type: "widget.add" }>): Outcome {
	if (c.id in doc.widgets) return refuse("WIDGET_EXISTS", `There is already a widget "${c.id}".`);
	if (!doc.tabs.some((tab) => tab.id === c.tab)) {
		return refuse("TAB_UNKNOWN", `There is no tab "${c.tab}".`);
	}
	const item = { widget: c.id, ...c.at };
	const tabs = doc.tabs.map((tab) =>
		tab.id === c.tab ? { ...tab, layout: packInto(tab.layout, [item]) } : tab,
	);
	return ok({ ...doc, tabs, widgets: { ...doc.widgets, [c.id]: c.widget } });
}

/** Removing a widget also removes it from every tab, and what an app keeps about it: nothing is left dangling. */
function removeWidget(doc: Doc, id: WidgetId): Outcome {
	if (!(id in doc.widgets)) return refuse("WIDGET_UNKNOWN", `There is no widget "${id}".`);
	const tabs = doc.tabs.map((tab) => ({
		...tab,
		layout: tab.layout.some((item) => item.widget === id)
			? compact(tab.layout.filter((item) => item.widget !== id))
			: tab.layout,
	}));
	return ok(withoutWidgets({ ...doc, tabs, widgets: without(doc.widgets, id) }, [id]));
}

function setQuery(doc: Doc, c: Extract<CommandBody, { type: "widget.setQuery" }>): Outcome {
	const widget: Widget | undefined = doc.widgets[c.id];
	if (!widget) return refuse("WIDGET_UNKNOWN", `There is no widget "${c.id}".`);
	const updated = { ...widget, queries: { ...widget.queries, [c.name]: c.query } };
	return ok({ ...doc, widgets: { ...doc.widgets, [c.id]: updated } });
}

function removeQuery(doc: Doc, c: Extract<CommandBody, { type: "widget.removeQuery" }>): Outcome {
	const widget = doc.widgets[c.id];
	if (widget === undefined) return refuse("WIDGET_UNKNOWN", `There is no widget "${c.id}".`);
	const updated = { ...widget, queries: without(widget.queries, c.name) };
	return ok({ ...doc, widgets: { ...doc.widgets, [c.id]: updated } });
}

/** A widget's display after an edit: replaced whole, or edited key by key; none once nothing is left. */
function displayAfter(widget: Widget, c: Extract<CommandBody, { type: "widget.update" }>) {
	const whole = c.display ?? widget.display;
	if (c.options === undefined) return whole === undefined ? {} : { display: whole };
	const display = editRecord(whole ?? {}, c.options);
	return Object.keys(display).length === 0 ? {} : { display };
}

function updateWidget(doc: Doc, c: Extract<CommandBody, { type: "widget.update" }>): Outcome {
	const widget = doc.widgets[c.id];
	if (widget === undefined) return refuse("WIDGET_UNKNOWN", `There is no widget "${c.id}".`);
	const { description: _was, display: _shown, ...undescribed } = widget;
	// A description given replaces the widget's; an empty one removes it.
	const description = c.description ?? widget.description ?? "";
	const updated: Widget = {
		...undescribed,
		...(description === "" ? {} : { description }),
		...(c.title === undefined ? {} : { title: c.title }),
		...(c.kind === undefined ? {} : { kind: c.kind }),
		...displayAfter(widget, c),
	};
	return ok({ ...doc, widgets: { ...doc.widgets, [c.id]: updated } });
}

/** Moves a widget onto a tab at a place and size; the widgets it would overlap move down. */
function moveWidget(doc: Doc, c: Extract<CommandBody, { type: "widget.move" }>): Outcome {
	if (!(c.id in doc.widgets)) return refuse("WIDGET_UNKNOWN", `There is no widget "${c.id}".`);
	if (!doc.tabs.some((tab) => tab.id === c.tab))
		return refuse("TAB_UNKNOWN", `There is no tab "${c.tab}".`);
	const item = { widget: c.id, ...c.at };
	const tabs = doc.tabs.map((tab) => {
		if (tab.id === c.tab) return { ...tab, layout: placeItem(tab.layout, item) };
		// Only the tab it left closes up; every other tab keeps its own spacing.
		if (!tab.layout.some((i) => i.widget === c.id)) return tab;
		return { ...tab, layout: compact(tab.layout.filter((i) => i.widget !== c.id)) };
	});
	return ok({ ...doc, tabs });
}

/**
 * Applies one command to a document and returns the new document, or the reason it was
 * refused. Pure: the input document is never changed. `specs/Document.tla` checks the
 * invariants this keeps on every reachable document, and a proof compares the two case by case.
 */
export function reduce(doc: Doc, command: CommandBody): Outcome {
	if (isWidgetCommand(command)) return reduceWidget(doc, command);
	if (isTabCommand(command)) return reduceTab(doc, command);
	if (isControlCommand(command)) return reduceControl(doc, command);
	if (isScopeCommand(command)) return reduceScope(doc, command);
	return command.type === "meta.set" ? setMeta(doc, command) : reduceExt(doc, command);
}

type WidgetCommand = Extract<CommandBody, { type: `widget.${string}` }>;
const isWidgetCommand = (c: CommandBody): c is WidgetCommand => c.type.startsWith("widget.");

function reduceWidget(doc: Doc, command: WidgetCommand): Outcome {
	switch (command.type) {
		case "widget.add":
			return addWidget(doc, command);
		case "widget.remove":
			return removeWidget(doc, command.id);
		case "widget.setQuery":
			return setQuery(doc, command);
		case "widget.removeQuery":
			return removeQuery(doc, command);
		case "widget.update":
			return updateWidget(doc, command);
		case "widget.move":
			return moveWidget(doc, command);
	}
}

/**
 * Applies a batch in order. A batch is all or nothing: the first refusal refuses the batch
 * and the document is unchanged.
 */
export function reduceAll(doc: Doc, commands: readonly CommandBody[]): Outcome {
	return commands.reduce<Outcome>((outcome, command) => {
		return outcome.ok ? reduce(outcome.doc, command) : outcome;
	}, ok(doc));
}

/** Changing a lock needs `manage`, whatever path produced the change. */
export function lockChanged(before: Doc, after: Doc): boolean {
	return canonical(before.scope.lock ?? []) !== canonical(after.scope.lock ?? []);
}
