import type { Compare, Grain, RelativeRange } from "@derive-to/dashboards-core";
import type { BuilderMessages } from "./builder/words";
import type { DrillMessages } from "./drill/words";
import type { EditMessages } from "./edit-words";
import type { ExploreMessages } from "./explore/words";
import type { FilterWords } from "./filters/words";
import type { ReviewMessages } from "./review-words";

/** The kinds of chart a tile draws, as a chart's table names its picture to a screen reader. */
export type ChartKind =
	| "line"
	| "bar"
	| "area"
	| "multiples"
	| "heatmap"
	| "funnel"
	| "parts"
	| "density"
	| "scatter"
	| "slope"
	| "interval"
	| "calendar"
	| "chord"
	| "loom";

/**
 * Every word the built-in components show. English by default; pass `messages` to the
 * provider to change any of them, for another language or another house style.
 */
export type Messages = ReviewMessages &
	EditMessages &
	DrillMessages &
	BuilderMessages &
	ExploreMessages & {
		/** A dimension cell for the values a limit left out. */
		other: string;
		/** A dimension cell for every value: a total row. */
		total: string;
		/** A dimension with no value on that row. */
		empty: string;
		/** A number with no value: null, or a division by zero. */
		noValue: string;
		/** On a table column's header, which sorts the rows by it: "Sort by Revenue". */
		sortBy: (column: string) => string;
		/** Under a long table that draws its first rows only: "Show 500 more of 5,000 rows". Both counts are already written for the reader. */
		showMoreRows: (more: string, of: string) => string;
		/** On the same button once every row is drawn: folds a long table or list back to its first rows. */
		showFirstRows: (first: string) => string;
		loading: string;
		/** A tile of a kind no renderer draws: the kind, and the kinds the provider has renderers for. */
		noRenderer: (kind: string, kinds: readonly string[]) => string;
		noAccess: string;
		noData: string;
		/** A point a chart marks because it stands out from the rest of its series (with notes on). */
		unusualPoint: (direction: "up" | "down") => string;
		/** Before a note an agent wrote, on a chart's mark: "Agent". */
		agentNote: string;
		/** Writing a note where there is none: "Add note". */
		noteAdd: string;
		/** Changing a note: "Edit". */
		noteEdit: string;
		/** Taking a note away: "Delete", then, asking, "Delete note?". */
		noteDelete: string;
		noteDeleteConfirm: string;
		noteSave: string;
		noteCancel: string;
		/** The note box's name, for a screen reader, and what it shows while empty. */
		notePlaceholder: string;
		/** Someone else saved this note while it was being written; theirs follows. */
		noteConflict: string;
		/** A delete that met a note someone else changed since it was read: theirs follows, kept. */
		noteConflictDelete: string;
		/** Someone else took this note away while it was being written. */
		noteGone: string;
		noteKeepTheirs: string;
		noteOverwrite: string;
		/** A note that could not be saved or taken away: what it was is put back. */
		noteFailed: string;
		/** The writer's own words beside someone else's note, in a conflict, for a screen reader. */
		noteYours: string;
		/** Starts a note on a span of time under a chart over time: "Note a span". */
		noteSpan: string;
		/** The first and the last day of a span a note is on. */
		noteSpanFrom: string;
		/** Under a span's days when the last comes before the first. */
		noteSpanOrder: string;
		noteSpanTo: string;
		/** The dashboard's notes could not be read; notes stay hidden until they can be. */
		notesFailed: string;
		noRows: string;
		/** Beside the last time bucket while it is still running: its value is not final yet. */
		soFar: string;
		/**
		 * Under a number with a target (`display.target`) it fills toward: its share of the
		 * target, then the target's label and its value ("72% of Goal 500"). `over` when the
		 * target is a limit (its measure is better lower) and the number is past it.
		 */
		targetShare: (reached: {
			share: string;
			label: string;
			target: string;
			over: boolean;
		}) => string;
		/**
		 * Under a number with a target its value fills toward nothing (an average, a target of
		 * zero): whether it is over, under or at the target ("Over Target 4 hr").
		 */
		targetStands: (stands: {
			way: "over" | "under" | "at";
			label: string;
			target: string;
		}) => string;
		/**
		 * In place of a tile's dates, once the viewer has picked dates, on a tile that reads every
		 * date whatever is picked (a lifetime figure).
		 */
		tileAllTime: string;
		dashboardFailed: string;
		/**
		 * After `dashboardFailed`, when something in front of the handler answered that the
		 * viewer is not signed in or may not ask (a 401 or a 403 with no handler behind it):
		 * most often a session that ended while the page was open.
		 */
		dashboardSignedOut: string;
		/**
		 * After `dashboardFailed`, when nothing is mounted where the page asks (a 404 with no
		 * handler behind it): the page is set up wrong, which a retry does not change. What is
		 * missing is written to the browser's console.
		 */
		dashboardSetup: string;
		/** After `dashboardFailed`, with "Try again": the server said to wait (a 429, a 503). */
		dashboardBusy: string;
		/** After `dashboardFailed`, with "Try again": the server failed (a 500). */
		dashboardServerFailed: string;
		/** An action that never reached the server, or met a server that could not answer just now. */
		serverUnreachable: string;
		/** A dashboard already shown, while the server cannot be reached. */
		dashboardUnreachable: string;
		/**
		 * A dashboard already shown, when reading it again met a sign-in layer turning the viewer
		 * away (a 401, a 403 or a redirect with no handler behind it): the session may have ended.
		 * It does not update until the viewer signs in again.
		 */
		dashboardSignedOutShown: string;
		/**
		 * On a tile that still shows its answer to the filters picked before, because a sign-in
		 * layer turned away its request for the filters picked now.
		 */
		tileNotUpdated: string;
		/**
		 * On a tile that still shows its answer to the filters picked before, because the request
		 * for the filters picked now did not arrive or the server failed it: it is asked for again.
		 */
		tileNotUpdatedYet: string;
		/** Shown while a new read is pending and earlier tile values remain visible. */
		updatingTiles: string;
		/** The hover and label of the mark on a tile that ignores the filters viewers pick (`display.keepFilters`). */
		tileKeepsFilters: string;
		/** Said to a screen reader when a click on a tile answered in the browser opened nothing (the server did not answer it). */
		drillNotOpened: string;
		/** Said once for the whole dashboard, to a screen reader: how many tiles are not updated yet. */
		tilesNotUpdatedYet: (tiles: number) => string;
		/** Share, where the clipboard is refused: the line over the link to copy by hand. */
		shareCopyByHand: string;
		/** A dashboard this viewer cannot find: never published, removed, or not shared with them. */
		dashboardMissing: string;
		rowsFailed: string;
		/** The tile button that opens the rows behind it. */
		rows: string;
		close: string;
		showMore: string;
		/** How many rows the rows panel shows, and whether there are more. */
		rowsShowing: (n: number, more: boolean) => string;
		reset: string;
		/** The filter bar's words; any subset, the rest stay English. */
		filterBar?: Partial<FilterWords>;
		rowsBehind: (title: string) => string;
		/** The one button a narrow tile has for Rows, CSV and Explore, for a screen reader. */
		tileOptions: (title: string) => string;
		/** On a tile's button that saves its answer as a file. */
		csv: string;
		/** What that button does, for a screen reader: "Download Revenue by plan as CSV". */
		csvLabel: (title: string) => string;
		notFilteredBy: (controls: readonly string[]) => string;
		firstRows: (count: number) => string;
		/** A date-range preset: "Today", "Last 7 days", "This month", "Last month", "Previous 3 months". */
		range: (range: RelativeRange) => string;
		// The widget builder.
		untitledWidget: string;
		save: string;
		cancel: string;
		measure: string;
		add: string;
		overTime: string;
		groupBy: string;
		filters: string;
		calculations: string;
		searchFields: string;
		pickMeasure: string;
		pickMeasureHint: string;
		noGroups: string;
		noFilters: string;
		noCalculations: string;
		/** Time-grain option that keeps the selected date range without splitting it into buckets. */
		allTime: string;
		grains: Record<"minute" | "hour" | "day" | "week" | "month" | "quarter" | "year", string>;
		kinds: Record<string, string>;
		topValues: (n: number) => string;
		keepTop: string;
		rankBy: string;
		rankMost: string;
		rankFewest: string;
		groupRest: string;
		/** A field search row's star, that keeps the field among the favorites. */
		favorite: string;
		comparedWith: (period: Compare) => string;
		presets: Record<"share" | "bucketShare" | "change" | "difference", string>;
		is: string;
		isNot: string;
		addFilter: string;
		data: string;
		rowCount: (n: number) => string;
		remove: string;
		formats: Record<"number" | "percent" | "currency" | "duration", string>;
		name: string;
		showsAs: string;
		/** Another source's measures, which start a new widget when picked. */
		startsNew: string;
		/** Screen-reader names: the builder's title field and its chart kinds. */
		widgetTitle: string;
		chartKinds: string;
		pickerHint: string;
		searchValues: string;
		moreRows: (n: number) => string;
		options: string;
		copyJson: string;
		copied: string;
		/** A formula ref that reads another row, in words: "Tasks (all rows)". */
		refOf: Record<"total" | "bucket" | "previous", string>;
		/** Under Over time: calcs a change of time removed, since they no longer fit. */
		removedCalcs: (names: readonly string[]) => string;
		/** Under a chart: the values it does not draw, which the table shows. */
		notDrawn: (labels: readonly string[]) => string;
		/** A chart's data table caption, read by screen readers in place of the picture. */
		chartTable: (chart: { title: string; kind: ChartKind; points: number }) => string;
		/** The name of a chart's list of points to open; arrow keys move along it. */
		chartPoints: string;
		/** Keyboard shortcut for opening a full line series. */
		chartSeriesShortcut?: string;
		/** When there is data but the plot has no room. */
		chartTooSmall?: string;
		/** Navigation for a large chart reader table. */
		chartTablePages?: {
			previous: string;
			next: string;
			range: (first: number, last: number, total: number, axis: "rows" | "columns") => string;
		};
		/** Wording for native chart marks, tooltips and visible aggregation notes. */
		chartPartial?: string;
		/** A scatter shown in one plot because the answer has no grouping field. */
		chartPanelsNeedGroup?: string;
		chartAveraged?: (count: number) => string;
		chartMerged?: (count: number, grain: Grain, approximate: boolean) => string;
		/**
		 * Under a bar chart whose bars each add up a split: the parts, the first few by name and
		 * the rest counted with `moreRows`. Default: "Each bar adds up low, high and Other. Show it
		 * as a table to see each."
		 */
		chartSummed?: (parts: readonly string[]) => string;
		chartFunnel?: {
			continues: (percent: string) => string;
			largestDrop: string;
			ofAll: (percent: string) => string;
			ofFirstStep: (percent: string) => string;
			ofStepBefore: (percent: string) => string;
		};
		/** What the builder keeps as it was, though it cannot edit it: `display` is a display option it does not offer for the kind. */
		keptAside: (kept: {
			display: boolean;
			queries: readonly string[];
			fields: readonly string[];
		}) => string;
		/** A widget the builder cannot open: it has no main query to edit. */
		noMainQuery: (title: string) => string;
		/** Under the chart kinds: which dashboard filters the widget will follow. */
		followsFilters: (labels: readonly string[]) => string;
		/** The grip that reorders a group. */
		reorder: string;
		// Editing a dashboard.
		edit: string;
		openingEditor: string;
		/** Edit, when the viewer left a draft open: it picks up where they stopped. */
		resumeEditing: string;
		/** Over a dashboard being edited: who sees the changes. */
		editing: string;
		publish: string;
		discard: string;
		/** Leaving edit mode with no changes: nothing to discard, so nothing is asked. */
		doneEditing: string;
		addWidget: string;
		/** The heading of the panel it opens. */
		addWidgetTitle: string;
		addToDashboard: string;
		/** Screen-reader names of a tile's Edit and Remove, which say which tile. */
		editWidget: (title: string) => string;
		removeWidget: (title: string) => string;
		moveUp: (title: string) => string;
		/** Where a tile is after a keyboard move or resize, for a screen reader. */
		placedAt: (at: { x: number; y: number; w: number; h: number }) => string;
		moveDown: (title: string) => string;
		/** Screen-reader names of a tile's grip and corner while editing, and the hint they share. */
		moveWidget: (title: string) => string;
		resizeWidget: (title: string) => string;
		arrangeHint: string;
		undo: string;
		discardAsk: (changes: number) => string;
		/** A tab with no widgets yet, while editing. */
		emptyTab: string;
		/** Applies the suggested tiles together to an empty tab. */
		addStarterLayout?: string;
		/** Accessible name of the list of suggested widget titles. */
		starterPreview?: string;
		/** After the last tab while editing: adds a tab. */
		addTab: string;
		/** A new tab's name: "New tab", then "New tab 2" when that is taken. */
		newTab: (n: number) => string;
		/** The field a tab's name is edited in, and what it says when left empty. */
		tabName: string;
		tabNameEmpty: string;
		/** What the name field says of a name another tab already has, with that tab's name as it writes it. */
		tabNameTaken: (title: string) => string;
		/** Screen-reader name of the button that opens a tab's menu, which says which tab. */
		tabOptions: (title: string) => string;
		/** A tab's menu: Rename, Move left, Move right, Remove tab. */
		renameTab: string;
		moveTabLeft: string;
		moveTabRight: string;
		removeTab: string;
		/** Remove tab while it asks, naming the tab and how many tiles go with it. */
		removeTabAsk: (title: string, tiles: number) => string;
		/** What Remove tab reads while its question is asked: the answer that removes the tab. */
		removeTabYes: string;
		/** Why the only tab cannot be removed. */
		lastTab: string;
		/** The button that confirms a discard, so it never reads the same as the one that asked. */
		discardConfirm: string;
		/** Discard on a dashboard never published, which goes with its draft. */
		deleteNewAsk: string;
		deleteNewConfirm: string;
		/** Delete on a published dashboard: it goes for everyone. */
		deleteDashboard: string;
		deleteAsk: string;
		keepEditing: string;
		/** An edit that never reached the server: offline, or the server is down. */
		unreachable: string;
		retrySave: string;
		retryCreate: string;
		/** Said when a tile is removed while editing. */
		removedTile: (title: string) => string;
		/** A tile whose request never reached the server, and one the server failed (5xx). */
		tileUnreachable: string;
		tileServerFailed: string;
		/**
		 * A tile whose chart could not be drawn: what draws it threw. The error itself is a
		 * developer's, and goes to the provider's `onError` and the console, never to the viewer.
		 */
		tileFailed: string;
		mainOnly?: string;
		missingQuery?: (name: string) => string;
		/** In place of a tile whose saved options its kind can no longer read, by the kind's name. */
		optionsUnread?: (kind: string) => string;
		extraRows?: (name: string) => string;
		mainCsv?: string;
		/** A list (a field's values, the history) that could not be read; with drillRetry beside it. */
		readFailed: string;
		/** A field with no values this viewer can see (or none matching the search). */
		noValues: string;
		/** An empty page of a list its source cut: the value may exist past what was read. */
		valuesCut: string;
		/** Copy refused by the browser: the text is shown to copy by hand. */
		copyByHand: string;
		/** Said once a draft is discarded, as focus returns to Edit. */
		changesDiscarded: string;
		/** Draft refusals, in words that say what to do. */
		draftChanged: string;
		draftClosed: string;
		replayRefused: (reason: string) => string;
		// New dashboards and the list.
		dashboards: string;
		newDashboard: string;
		untitledDashboard: string;
		/** Beside a dashboard only its maker sees yet. */
		unpublished: string;
		/** Over the dashboards the app ships (`default:` ids), when the list has others too. */
		builtIn: string;
		/** Over the dashboards made in the app, under the built-in ones. */
		madeHere: string;
		dashboardTitle: string;
		// History.
		history: string;
		noHistory: string;
		current: string;
		version: (n: number) => string;
		restoredFrom: (n: number) => string;
		restore: string;
		restoreAsk: (n: number) => string;
		listFailed: string;
		/** Why the builder's chart did not draw, each saying what to do. */
		previewForbidden: string;
		previewSlow: string;
		previewInvalid: (reason: string) => string;
		previewFailed: string;
	};

export { ENGLISH } from "./english";

/** What formatting a cell reads besides its column: the locale, the words, and the zone times show in. */
export type CellFormat = {
	locale?: string | undefined;
	messages?: Messages;
	timeZone?: string | undefined;
	/** The provider's `percentPlaces`: the decimals of a percent whose column asks for none. */
	percentPlaces?: number | undefined;
};
