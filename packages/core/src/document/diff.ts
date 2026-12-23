import { canonical } from "../value/canonical";
import { extBeside } from "./ext";
import type { Doc, LayoutItem, TabId, Widget, WidgetId } from "./types";

/** Where a widget sits: its tab and its place on it. */
export type Placement = { tab: TabId; at: Omit<LayoutItem, "widget"> };

/** Every part of a widget an edit can touch, in the order a reader meets them. */
export const WIDGET_PARTS = ["title", "description", "kind", "display", "query"] as const;
/** What a widget edit touched. */
export type WidgetPart = (typeof WIDGET_PARTS)[number];

/**
 * One difference between two versions of a dashboard, as a person reads it: per widget (added,
 * removed, edited, moved), the title and description, a filter control, the lock. A widget's
 * title is the newer one, or the last one it had when it was removed.
 */
export type Change =
	| { kind: "widget.added"; widget: WidgetId; title: string; place?: Placement }
	| { kind: "widget.removed"; widget: WidgetId; title: string; place?: Placement }
	| { kind: "widget.edited"; widget: WidgetId; title: string; parts: readonly WidgetPart[] }
	| {
			kind: "widget.moved";
			widget: WidgetId;
			title: string;
			from?: Placement;
			to?: Placement;
			/** Moved only to make room: no edit named it, another one's move or removal pushed it. */
			shifted?: true;
	  }
	| { kind: "meta"; title?: { from: string; to: string }; description?: true }
	| {
			kind: "control.added" | "control.removed" | "control.changed" | "control.moved";
			control: string;
			label: string;
	  }
	| { kind: "tab.added" | "tab.removed" | "tab.renamed" | "tab.moved"; tab: string; title: string }
	| { kind: "lock" }
	/** The dashboard's own filters, dates or zone: what every tile starts from. */
	| { kind: "scope"; parts: readonly ScopePart[] }
	/** An app's own data on the document. */
	| { kind: "ext"; app: string };

/** What of the dashboard's own scope an edit touched. */
export type ScopePart = "filters" | "dates" | "timezone";

const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

/** Where a widget is on a document's tabs, if anywhere. */
export function placementOf(doc: Doc, widget: WidgetId): Placement | undefined {
	for (const tab of doc.tabs) {
		const item = tab.layout.find((i) => i.widget === widget);
		if (item !== undefined) {
			const { widget: _w, ...at } = item;
			return { tab: tab.id, at };
		}
	}
	return undefined;
}

function partsChanged(before: Widget, after: Widget): WidgetPart[] {
	const kept: Record<WidgetPart, boolean> = {
		title: before.title === after.title,
		description: (before.description ?? "") === (after.description ?? ""),
		kind: before.kind === after.kind,
		display: same(before.display, after.display),
		query: same(before.queries, after.queries),
	};
	return WIDGET_PARTS.filter((part) => !kept[part]);
}

const withPlace = (place: Placement | undefined) => (place === undefined ? {} : { place });

/** Marks each move of a widget no edit named as `shifted`: room made for another change. */
export function markShifted(changes: readonly Change[], named: ReadonlySet<WidgetId>): Change[] {
	return changes.map((c) =>
		c.kind === "widget.moved" && !named.has(c.widget) ? { ...c, shifted: true as const } : c,
	);
}

/** How one widget differs between two documents: added, removed, edited, moved; none when the same. */
export function widgetDiff(before: Doc, after: Doc, id: WidgetId): Change[] {
	const [old, widget] = [before.widgets[id], after.widgets[id]];
	if (widget === undefined)
		return old === undefined
			? []
			: [
					{
						kind: "widget.removed",
						widget: id,
						title: old.title,
						...withPlace(placementOf(before, id)),
					},
				];
	const place = placementOf(after, id);
	if (old === undefined)
		return [{ kind: "widget.added", widget: id, title: widget.title, ...withPlace(place) }];
	const changes: Change[] = [];
	const parts = partsChanged(old, widget);
	if (parts.length > 0)
		changes.push({ kind: "widget.edited", widget: id, title: widget.title, parts });
	const from = placementOf(before, id);
	if (!same(from, place))
		changes.push({
			kind: "widget.moved",
			widget: id,
			title: widget.title,
			...(from === undefined ? {} : { from }),
			...(place === undefined ? {} : { to: place }),
		});
	return changes;
}

/** The widget changes, in the newer document's reading order, then the removed ones. */
function widgetChanges(before: Doc, after: Doc): Change[] {
	return [
		...Object.keys(after.widgets).flatMap((id) => widgetDiff(before, after, id)),
		...Object.keys(before.widgets)
			.filter((id) => !(id in after.widgets))
			.flatMap((id) => widgetDiff(before, after, id)),
	];
}

function metaChange(before: Doc, after: Doc): Change[] {
	const title = before.meta.title === after.meta.title;
	const description = (before.meta.description ?? "") === (after.meta.description ?? "");
	if (title && description) return [];
	return [
		{
			kind: "meta",
			...(title ? {} : { title: { from: before.meta.title, to: after.meta.title } }),
			...(description ? {} : { description: true as const }),
		},
	];
}

/** The ids of a list that the other version has too, in this one's order. */
const orderIn = (list: readonly { id: string }[], other: { has(id: string): boolean }) =>
	list.filter(({ id }) => other.has(id)).map(({ id }) => id);

function controlChanges(before: Doc, after: Doc): Change[] {
	const had = new Map(before.controls.map((c) => [c.id, c]));
	const has = new Set(after.controls.map((c) => c.id));
	const [wasAt, isAt] = [orderIn(before.controls, has), orderIn(after.controls, had)];
	return [
		...after.controls.flatMap((c): Change[] => {
			const old = had.get(c.id);
			if (old === undefined) return [{ kind: "control.added", control: c.id, label: c.label }];
			const at = { control: c.id, label: c.label };
			return [
				...(same(old, c) ? [] : [{ kind: "control.changed" as const, ...at }]),
				...(wasAt.indexOf(c.id) === isAt.indexOf(c.id)
					? []
					: [{ kind: "control.moved" as const, ...at }]),
			];
		}),
		...before.controls
			.filter((c) => !has.has(c.id))
			.map((c): Change => ({ kind: "control.removed", control: c.id, label: c.label })),
	];
}

/** Tabs added, removed, renamed or moved to another position. */
function tabChanges(before: Doc, after: Doc): Change[] {
	const had = new Map(before.tabs.map((t, i) => [t.id, { tab: t, i }]));
	const has = new Set(after.tabs.map((t) => t.id));
	const [wasAt, isAt] = [orderIn(before.tabs, has), orderIn(after.tabs, had)];
	return [
		...after.tabs.flatMap((t): Change[] => {
			const old = had.get(t.id)?.tab;
			if (old === undefined) return [{ kind: "tab.added", tab: t.id, title: t.title }];
			const moved = wasAt.indexOf(t.id) !== isAt.indexOf(t.id);
			return [
				...(old.title === t.title
					? []
					: [{ kind: "tab.renamed" as const, tab: t.id, title: t.title }]),
				...(moved ? [{ kind: "tab.moved" as const, tab: t.id, title: t.title }] : []),
			];
		}),
		...before.tabs
			.filter((t) => !has.has(t.id))
			.map((t): Change => ({ kind: "tab.removed", tab: t.id, title: t.title })),
	];
}

/** What the dashboard's own scope changed: its filters, its dates, its zone. */
function scopeChanges(before: Doc, after: Doc): Change[] {
	const parts: ScopePart[] = [
		...(same(before.scope.bySource, after.scope.bySource) ? [] : (["filters"] as const)),
		...(same(before.scope.dateRange, after.scope.dateRange) ? [] : (["dates"] as const)),
		...(before.scope.timezone === after.scope.timezone ? [] : (["timezone"] as const)),
	];
	return parts.length === 0 ? [] : [{ kind: "scope", parts }];
}

/** What an app keeps, but for what it keeps about a widget whose own change says it. */
function extChanges(before: Doc, after: Doc, widgets: readonly Change[]): Change[] {
	const said = widgets.flatMap((change) => changedWidget(change) ?? []);
	const [was, is] = [extBeside(before, said), extBeside(after, said)];
	const apps = [...new Set([...Object.keys(was), ...Object.keys(is)])];
	return apps.filter((app) => !same(was[app], is[app])).map((app) => ({ kind: "ext", app }));
}

/**
 * What changed from `before` to `after`, as a list a person can review: empty exactly when the
 * two agree on everything a command can change (title, description, tabs, widgets, layout,
 * filter controls, scope, lock, an app's data). Pure; the order is stable, as listed here.
 */
export function diffDocs(before: Doc, after: Doc): Change[] {
	const widgets = widgetChanges(before, after);
	return [
		...metaChange(before, after),
		...tabChanges(before, after),
		...widgets,
		...controlChanges(before, after),
		...(same(before.scope.lock ?? [], after.scope.lock ?? []) ? [] : [{ kind: "lock" as const }]),
		...scopeChanges(before, after),
		...extChanges(before, after, widgets),
	];
}

/** The widget a change is about, when it is about one, so a list and a canvas can point at each other. */
export function changedWidget(change: Change): WidgetId | undefined {
	return "widget" in change ? change.widget : undefined;
}
