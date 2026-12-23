import { canonical } from "../value/canonical";
import { normalDoc } from "./normal";
import { recordEdits } from "./record-edit";
import { reduceAll } from "./reduce";
import { readingOrder } from "./stacked";
import type { CommandBody, Doc, Scope, Tab, Widget, WidgetId } from "./types";

/**
 * The commands that turn one document into another. This is how an app that keeps its dashboards
 * in a form of its own saves in the library's: it hands over the whole document, and what is
 * stored, reviewed, merged and undone is the edits, each to the one thing it changed.
 */

const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

const gone = (before: object, after: object) =>
	Object.keys(before).filter((key) => !Object.hasOwn(after, key));

/** What one widget's title, description and kind become: none when all three are the same. */
function detailEdits(id: WidgetId, before: Widget, after: Widget): CommandBody[] {
	const { title, kind, description = "" } = after;
	const set = {
		...(before.title === title ? {} : { title }),
		...((before.description ?? "") === description ? {} : { description }),
		...(before.kind === kind ? {} : { kind }),
	};
	return Object.keys(set).length === 0 ? [] : [{ type: "widget.update", id, ...set }];
}

/** The edits that turn a widget into another with its id, one command to each thing that changed. */
export function widgetEdits(id: WidgetId, before: Widget, after: Widget): CommandBody[] {
	return [
		...detailEdits(id, before, after),
		...recordEdits(before.display ?? {}, after.display ?? {}).map(
			(options): CommandBody => ({ type: "widget.update", id, options }),
		),
		...Object.entries(after.queries)
			.filter(([name, query]) => !same(before.queries[name], query))
			.map(([name, query]): CommandBody => ({ type: "widget.setQuery", id, name, query })),
		...gone(before.queries, after.queries).map(
			(name): CommandBody => ({ type: "widget.removeQuery", id, name }),
		),
	];
}

function metaEdits(before: Doc, after: Doc): CommandBody[] {
	const { title, description = "" } = after.meta;
	const set = {
		...(before.meta.title === title ? {} : { title }),
		...((before.meta.description ?? "") === description ? {} : { description }),
	};
	return Object.keys(set).length === 0 ? [] : [{ type: "meta.set", ...set }];
}

/** Tabs added and renamed; the ones to remove go last, once every widget that stays has left them. */
function tabEdits(before: Doc, after: Doc): CommandBody[] {
	const had = new Map(before.tabs.map((tab) => [tab.id, tab.title]));
	return after.tabs.flatMap(({ id, title }): CommandBody[] => {
		if (!had.has(id)) return [{ type: "tab.add", id, title }];
		return had.get(id) === title ? [] : [{ type: "tab.update", id, title }];
	});
}

/**
 * The widgets added, removed and edited, on tabs that are there by now. Where each one sits comes
 * after (`arrangeEdits`), so an added one is put anywhere on its tab.
 */
function contentEdits(before: Doc, after: Doc): CommandBody[] {
	const removed = gone(before.widgets, after.widgets).map(
		(id): CommandBody => ({ type: "widget.remove", id }),
	);
	const rest = after.tabs.flatMap(({ id: tab, layout }) =>
		layout.flatMap(({ widget: id, ...at }): CommandBody[] => {
			const [was, widget] = [before.widgets[id], after.widgets[id]];
			if (widget === undefined) return [];
			return was === undefined
				? [{ type: "widget.add", tab, id, widget, at }]
				: widgetEdits(id, was, widget);
		}),
	);
	return [...removed, ...rest];
}

/** The items that must move so a list is in the order wanted, each to its place, first to last. */
function moves(has: readonly string[], wanted: readonly string[]): { id: string; to: number }[] {
	const order = has.filter((id) => wanted.includes(id));
	const made: { id: string; to: number }[] = [];
	for (const [to, id] of wanted.entries()) {
		if (order[to] === id) continue;
		order.splice(order.indexOf(id), 1);
		order.splice(to, 0, id);
		made.push({ id, to });
	}
	return made;
}

/** The tabs that go, then the ones out of order moved: `tabEdits` put each new one at the end. */
function tabOrder(before: Doc, after: Doc): CommandBody[] {
	const wanted = after.tabs.map(({ id }) => id);
	const had = before.tabs.map(({ id }) => id);
	const now = [...had, ...wanted.filter((id) => !had.includes(id))];
	return [
		...had
			.filter((id) => !wanted.includes(id))
			.map((id): CommandBody => ({ type: "tab.remove", id })),
		...moves(now, wanted).map(({ id, to }): CommandBody => ({ type: "tab.move", id, to })),
	];
}

function controlEdits(before: Doc, after: Doc): CommandBody[] {
	const had = new Map(before.controls.map((control) => [control.id, control]));
	const wanted = after.controls.map(({ id }) => id);
	const kept = before.controls.map(({ id }) => id).filter((id) => wanted.includes(id));
	const added = wanted.filter((id) => !had.has(id));
	return [
		...before.controls
			.filter(({ id }) => !wanted.includes(id))
			.map(({ id }): CommandBody => ({ type: "control.remove", id })),
		...after.controls.flatMap((control): CommandBody[] => {
			const old = had.get(control.id);
			if (old === undefined) return [{ type: "control.add", control }];
			return same(old, control) ? [] : [{ type: "control.update", control }];
		}),
		...moves([...kept, ...added], wanted).map(
			({ id, to }): CommandBody => ({ type: "control.move", id, to }),
		),
	];
}

/** What an optional part of the scope becomes: nothing when it is the same, null when it goes. */
const partEdit = <K extends "dateRange" | "timezone">(key: K, before: Scope, after: Scope) =>
	same(before[key], after[key]) ? {} : { [key]: after[key] ?? null };

function scopeEdits(before: Scope, after: Scope): CommandBody[] {
	const changed = Object.entries(after.bySource).filter(
		([source, filter]) => !same(before.bySource[source], filter),
	);
	const cleared = gone(before.bySource, after.bySource).map((source) => [source, null] as const);
	const bySource = Object.fromEntries([...changed, ...cleared]);
	const set = {
		...(Object.keys(bySource).length === 0 ? {} : { bySource }),
		...partEdit("dateRange", before, after),
		...partEdit("timezone", before, after),
	};
	return Object.keys(set).length === 0 ? [] : [{ type: "scope.set", ...set }];
}

/** The lock's edits: entries keep their order, so one out of place is taken off and put back. */
function lockEdits(before: Scope, after: Scope): CommandBody[] {
	const [was, wanted] = [before.lock ?? [], after.lock ?? []];
	const ids = wanted.map(({ id }) => id);
	const kept = was.map(({ id }) => id).filter((id) => ids.includes(id));
	// The first entries that are still in order stay where they are; every one after is added again.
	const inOrder = kept.findIndex((id, i) => id !== ids[i]);
	const staying = new Set(inOrder === -1 ? kept : kept.slice(0, inOrder));
	return [
		...was
			.filter(({ id }) => !staying.has(id))
			.map(({ id }): CommandBody => ({ type: "lock.remove", id })),
		...wanted
			.filter((entry) => !staying.has(entry.id) || !was.some((old) => same(old, entry)))
			.map((entry): CommandBody => ({ type: "lock.set", entry })),
	];
}

function extEdits(before: Doc, after: Doc): CommandBody[] {
	const [was, wanted] = [before.ext ?? {}, after.ext ?? {}];
	return [
		...Object.entries(wanted).flatMap(([app, slice]): CommandBody[] => {
			const old = was[app];
			const { v, ...data } = slice;
			const { v: oldV, ...oldData } = old ?? { v: undefined };
			const edits = recordEdits(oldData, data);
			if (edits.length === 0) return oldV === v ? [] : [{ type: "ext.set", app, v, edit: {} }];
			return edits.map((edit) => ({ type: "ext.set", app, v, edit }));
		}),
		...gone(was, wanted).map((app): CommandBody => ({ type: "ext.remove", app })),
	];
}

const applied = (doc: Doc, commands: readonly CommandBody[]): Doc => {
	const outcome = reduceAll(doc, commands);
	return outcome.ok ? outcome.doc : doc;
};

/** A tab's places as the normal form lists them, whatever order an edit left them in. */
const layoutOf = (doc: Doc, id: string) =>
	readingOrder(doc.tabs.find((tab) => tab.id === id)?.layout ?? []);

/**
 * The command that gives a tab its places. It names only the widgets that moved, so another
 * person's move of any other stays; all of them only where that would not end in the same layout.
 */
function arrangeTo(doc: Doc, { id, layout }: Tab): { doc: Doc; command: CommandBody } {
	const was = new Map(layoutOf(doc, id).map((item) => [item.widget, item]));
	const moved = layout.filter((item) => !same(was.get(item.widget), item));
	const command: CommandBody = { type: "tab.arrange", id, layout: moved };
	const next = applied(doc, [command]);
	if (same(layoutOf(next, id), layout)) return { doc: next, command };
	const whole: CommandBody = { ...command, layout };
	return { doc: applied(doc, [whole]), command: whole };
}

/** Each tab whose places are not yet the ones wanted, arranged. */
function arrangeOnce(from: Doc, after: Doc): { doc: Doc; commands: CommandBody[] } {
	let doc = from;
	const commands: CommandBody[] = [];
	for (const tab of after.tabs) {
		if (same(layoutOf(doc, tab.id), tab.layout)) continue;
		const made = arrangeTo(doc, tab);
		commands.push(made.command);
		doc = made.doc;
	}
	return { doc, commands };
}

/** The tabs' places: once so every widget is on its own tab, and again where one that left closed a tab up. */
function arrangeEdits(from: Doc, after: Doc): CommandBody[] {
	const first = arrangeOnce(from, after);
	return [...first.commands, ...arrangeOnce(first.doc, after).commands];
}

/**
 * The commands that turn `before` into `after`: `reduceAll(before, commandsBetween(before, after))`
 * is `after`, both in their normal form (`normalDoc`), and none when they are the same. Each
 * command changes one thing, so two people's documents saved over each other merge as their edits
 * would.
 */
export function commandsBetween(before: Doc, after: Doc): CommandBody[] {
	const [from, to] = [normalDoc(before), normalDoc(after)];
	const content = [...metaEdits(from, to), ...tabEdits(from, to), ...contentEdits(from, to)];
	const arranged = [...content, ...arrangeEdits(applied(from, content), to)];
	const settled = [
		...arranged,
		...tabOrder(from, to),
		...controlEdits(from, to),
		...scopeEdits(from.scope, to.scope),
		...lockEdits(from.scope, to.scope),
	];
	// Last, and from what the rest leaves: a widget takes what an app keeps about it when it goes.
	return [...settled, ...extEdits(applied(from, settled), to)];
}
