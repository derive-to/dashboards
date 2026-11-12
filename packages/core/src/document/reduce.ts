import type { DocumentRefusalCode } from "../error/codes";
import type { Issue } from "../types/primitives";
import { canonical } from "../value/canonical";
import type { CommandBody, Doc, Widget, WidgetId } from "./types";

export type Outcome = { ok: true; doc: Doc } | { ok: false; issue: Issue };

const ok = (doc: Doc): Outcome => ({ ok: true, doc });
const refuse = (code: DocumentRefusalCode, message: string): Outcome => ({
	ok: false,
	issue: { code, message, path: [] },
});

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
	return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
}

function setMeta(doc: Doc, c: Extract<CommandBody, { type: "meta.set" }>): Outcome {
	if (c.title === "") return refuse("TITLE_EMPTY", "A dashboard needs a title.");
	const title = c.title ?? doc.meta.title;
	const description = c.description ?? doc.meta.description;
	return ok({ ...doc, meta: description === undefined ? { title } : { title, description } });
}

function addWidget(doc: Doc, c: Extract<CommandBody, { type: "widget.add" }>): Outcome {
	if (c.id in doc.widgets) return refuse("WIDGET_EXISTS", `There is already a widget "${c.id}".`);
	if (!doc.tabs.some((tab) => tab.id === c.tab)) {
		return refuse("TAB_UNKNOWN", `There is no tab "${c.tab}".`);
	}
	const item = { widget: c.id, ...c.at };
	const tabs = doc.tabs.map((tab) =>
		tab.id === c.tab ? { ...tab, layout: [...tab.layout, item] } : tab,
	);
	return ok({ ...doc, tabs, widgets: { ...doc.widgets, [c.id]: c.widget } });
}

/** Removing a widget also removes it from every tab, so no layout item is left dangling. */
function removeWidget(doc: Doc, id: WidgetId): Outcome {
	if (!(id in doc.widgets)) return refuse("WIDGET_UNKNOWN", `There is no widget "${id}".`);
	const tabs = doc.tabs.map((tab) => ({
		...tab,
		layout: tab.layout.filter((item) => item.widget !== id),
	}));
	return ok({ ...doc, tabs, widgets: without(doc.widgets, id) });
}

function setQuery(doc: Doc, c: Extract<CommandBody, { type: "widget.setQuery" }>): Outcome {
	const widget: Widget | undefined = doc.widgets[c.id];
	if (!widget) return refuse("WIDGET_UNKNOWN", `There is no widget "${c.id}".`);
	const updated = { ...widget, queries: { ...widget.queries, [c.name]: c.query } };
	return ok({ ...doc, widgets: { ...doc.widgets, [c.id]: updated } });
}

function addControl(doc: Doc, c: Extract<CommandBody, { type: "control.add" }>): Outcome {
	if (doc.controls.some((control) => control.id === c.control.id)) {
		return refuse("CONTROL_EXISTS", `There is already a control "${c.control.id}".`);
	}
	return ok({ ...doc, controls: [...doc.controls, c.control] });
}

function removeControl(doc: Doc, id: string): Outcome {
	if (!doc.controls.some((control) => control.id === id)) {
		return refuse("CONTROL_UNKNOWN", `There is no control "${id}".`);
	}
	return ok({ ...doc, controls: doc.controls.filter((control) => control.id !== id) });
}

/** A lock entry with an existing id replaces it in place; a new id is added at the end. */
function setLock(doc: Doc, c: Extract<CommandBody, { type: "lock.set" }>): Outcome {
	const lock = doc.scope.lock ?? [];
	const exists = lock.some((entry) => entry.id === c.entry.id);
	const next = exists
		? lock.map((entry) => (entry.id === c.entry.id ? c.entry : entry))
		: [...lock, c.entry];
	return ok({ ...doc, scope: { ...doc.scope, lock: next } });
}

function removeLock(doc: Doc, id: string): Outcome {
	const lock = doc.scope.lock ?? [];
	if (!lock.some((entry) => entry.id === id)) {
		return refuse("LOCK_UNKNOWN", `There is no lock entry "${id}".`);
	}
	return ok({ ...doc, scope: { ...doc.scope, lock: lock.filter((entry) => entry.id !== id) } });
}

/**
 * Applies one command to a document and returns the new document, or the reason it was
 * refused. Pure: the input document is never changed. `lean/Kernel/Document.lean` proves the
 * invariants this keeps, and the laws compare the two case by case.
 */
export function reduce(doc: Doc, command: CommandBody): Outcome {
	switch (command.type) {
		case "meta.set":
			return setMeta(doc, command);
		case "widget.add":
			return addWidget(doc, command);
		case "widget.remove":
			return removeWidget(doc, command.id);
		case "widget.setQuery":
			return setQuery(doc, command);
		case "control.add":
			return addControl(doc, command);
		case "control.remove":
			return removeControl(doc, command.id);
		case "lock.set":
			return setLock(doc, command);
		case "lock.remove":
			return removeLock(doc, command.id);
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
