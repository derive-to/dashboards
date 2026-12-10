import type { StoredLockEntry } from "../query/compose";
import type { StoredFilter } from "../query/filter";
import type { Control, ControlId, DateRange, StoredQuery } from "../query/types";
import type { IanaZone, SourceName } from "../types/primitives";

export type WidgetId = string;
export type TabId = string;

/** Where a widget sits on its tab, in grid units. */
export type LayoutItem = { widget: WidgetId; x: number; y: number; w: number; h: number };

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
	/** One slice per plugin, under the plugin's key. */
	ext?: Record<string, { v: number }>;
};

export type CommandId = string;

/** What a command does. Every command addresses by id, never by array position. */
export type CommandBody =
	| { type: "meta.set"; title?: string; description?: string }
	| { type: "widget.add"; tab: TabId; id: WidgetId; widget: Widget; at: Omit<LayoutItem, "widget"> }
	| { type: "widget.remove"; id: WidgetId }
	| { type: "widget.setQuery"; id: WidgetId; name: string; query: StoredQuery }
	/**
	 * A widget's title, description, kind or display; its queries change with
	 * `widget.setQuery`. An empty description removes it.
	 */
	| {
			type: "widget.update";
			id: WidgetId;
			title?: string;
			description?: string;
			kind?: string;
			display?: Display;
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
	| { type: "control.add"; control: Control }
	| { type: "control.remove"; id: ControlId }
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
