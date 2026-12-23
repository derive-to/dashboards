import type { StoredLockEntry } from "../query/compose";
import type { StoredFilter } from "../query/filter";
import type { Control, ControlId, DateRange, StoredQuery } from "../query/types";
import type { IanaZone, SourceName } from "../types/primitives";
import type { RecordEdit } from "./record-edit";

export type WidgetId = string;
export type TabId = string;

/** Where a widget sits on its tab, in grid units. */
export type LayoutItem = {
	widget: WidgetId;
	x: number;
	y: number;
	w: number;
	h: number;
	/**
	 * A name two tiles share when they are one row that their places alone would read as two: one
	 * stacked over the other with nothing beside them (`rowsOf`). The kit reads it and keeps it,
	 * and never writes it: a release before 0.51 refuses a document that has one, so it is stored
	 * only once a host sends it.
	 */
	row?: string;
};

export type Tab = { id: TabId; title: string; layout: readonly LayoutItem[] };

export type Widget = {
	/** The renderer that draws it: "line", "bar", "table", "number", or a plugin's kind. */
	kind: string;
	title: string;
	/** A line under the title: what the tile shows, or how to read it. */
	description?: string;
	/** Named stored queries. The one a tile runs by default is "main". */
	queries: Record<string, StoredQuery>;
	display?: Display;
};

/**
 * How a widget is drawn: the renderer's own options, plus the two options that change its
 * answer: `keepDateRange` (the widget keeps its query's range over the viewer's and the
 * dashboard's) and `keepFilters` (the viewer's filter picks do not narrow it).
 */
export type Display = { keepDateRange?: boolean; keepFilters?: boolean } & Record<string, unknown>;

export type Scope = {
	/** A filter per source that every widget reading that source takes. */
	bySource: Record<SourceName, StoredFilter>;
	dateRange?: DateRange;
	timezone?: IanaZone;
	/** Core-owned. Changing it needs `manage`. */
	lock?: readonly StoredLockEntry[];
};

/**
 * One version of a dashboard. A published version never changes; a draft changes only
 * through commands. Title and description live here, so editing them is a draft edit like
 * any other.
 */
export type Doc = {
	specVersion: 1;
	meta: { title: string; description?: string };
	tabs: readonly Tab[];
	widgets: Record<WidgetId, Widget>;
	controls: readonly Control[];
	scope: Scope;
	/**
	 * One slice per plugin or app, under its key. What a slice keeps about one widget goes in its
	 * `widgets`, by the widget's id: it is copied when the widget is duplicated, and goes with it.
	 */
	ext?: Record<string, { v: number }>;
};

export type CommandId = string;

/** What a command does. Every command addresses by id, never by array position. */
export type CommandBody =
	| { type: "meta.set"; title?: string; description?: string }
	| { type: "widget.add"; tab: TabId; id: WidgetId; widget: Widget; at: Omit<LayoutItem, "widget"> }
	| { type: "widget.remove"; id: WidgetId }
	| { type: "widget.setQuery"; id: WidgetId; name: string; query: StoredQuery }
	/** Takes a named query off a widget: an optional one its kind can be drawn without. */
	| { type: "widget.removeQuery"; id: WidgetId; name: string }
	/**
	 * A widget's title, description, kind or options; its queries change with
	 * `widget.setQuery`. An empty description removes it. `options` edits the display key by
	 * key, so two people's edits to different options both stay; `display` replaces it whole.
	 * Edits in a row that name the same `step` are one step of Undo: a title as it is typed.
	 */
	| {
			type: "widget.update";
			id: WidgetId;
			title?: string;
			description?: string;
			kind?: string;
			display?: Display;
			options?: RecordEdit;
			step?: string;
	  }
	/** A widget's place and size on its tab; others it would overlap move down. */
	| { type: "widget.move"; id: WidgetId; tab: TabId; at: Omit<LayoutItem, "widget"> }
	/** A new, empty tab, at a position (the end when absent). */
	| { type: "tab.add"; id: TabId; title: string; at?: number }
	| { type: "tab.update"; id: TabId; title: string }
	/** A tab to another position, counting from 0; the others keep their order. */
	| { type: "tab.move"; id: TabId; to: number }
	/** A tab and the widgets on it. The last tab cannot be removed. */
	| { type: "tab.remove"; id: TabId }
	/**
	 * A tab's whole layout at once: the widgets named take exactly these places, coming from any
	 * tab. A widget the document no longer has is left out, and one on the tab that is not named
	 * stays, below what would cover it: an arrangement made before someone added or removed a
	 * widget loses nobody's work.
	 */
	| { type: "tab.arrange"; id: TabId; layout: readonly LayoutItem[] }
	| { type: "control.add"; control: Control }
	/** A control in the place of the one with its id. */
	| { type: "control.update"; control: Control }
	/** A control to another position, counting from 0; the others keep their order. */
	| { type: "control.move"; id: ControlId; to: number }
	| { type: "control.remove"; id: ControlId }
	/** The dashboard's own filter for each source named, its dates and its zone; null takes one out. */
	| {
			type: "scope.set";
			bySource?: Readonly<Record<SourceName, StoredFilter | null>>;
			dateRange?: DateRange | null;
			timezone?: IanaZone | null;
	  }
	/** An app's own data on the document (`ext`), edited key by key; made when it is not there. */
	| { type: "ext.set"; app: string; v: number; edit: RecordEdit }
	| { type: "ext.remove"; app: string }
	| { type: "lock.set"; entry: StoredLockEntry }
	| { type: "lock.remove"; id: string };

/** A command as the client sends it: what it does, and its own id, so a retry is applied once. */
export type Command = CommandBody & { commandId: CommandId };

/** A document's first tab, empty: what a new document has, and a document written with no tabs. */
export const firstTab = (): Tab => ({ id: "main", title: "Overview", layout: [] });

/** The period a new dashboard reads: the last 30 whole days. */
const NEW_PERIOD = { last: 30, unit: "day", includeCurrent: false } as const;

/**
 * A dashboard a person starts: empty, reading the last 30 days, with a Period a viewer picks
 * from. Each widget added to it follows that period, so its tiles read the dates around them.
 */
export function newDoc(title: string): Doc {
	const doc = emptyDoc(title);
	return {
		...doc,
		controls: [
			{
				id: "period",
				label: "Period",
				kind: "date_range",
				presets: [
					{ last: 7, unit: "day", includeCurrent: false },
					NEW_PERIOD,
					{ last: 90, unit: "day", includeCurrent: false },
					{ last: 12, unit: "month", includeCurrent: true },
				],
			},
		],
		scope: { ...doc.scope, dateRange: NEW_PERIOD },
	};
}

export function emptyDoc(title: string): Doc {
	return {
		specVersion: 1,
		meta: { title },
		tabs: [firstTab()],
		widgets: {},
		controls: [],
		scope: { bySource: {} },
	};
}
