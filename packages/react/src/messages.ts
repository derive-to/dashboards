import type { RelativeRange } from "@derive-dashboards/core";

/**
 * Every word the built-in components show. English by default; pass `messages` to the
 * provider to change any of them, for another language or another house style.
 */
export type Messages = {
	/** A dimension cell for the values a limit left out. */
	other: string;
	/** A dimension cell for every value: a total row. */
	total: string;
	/** A dimension with no value on that row. */
	empty: string;
	/** A number with no value: null, or a division by zero. */
	noValue: string;
	loading: string;
	noAccess: string;
	noData: string;
	noRows: string;
	dashboardFailed: string;
	rowsFailed: string;
	/** The tile button that opens the rows behind it. */
	rows: string;
	close: string;
	showMore: string;
	reset: string;
	rowsBehind: (title: string) => string;
	notFilteredBy: (controls: readonly string[]) => string;
	firstRows: (count: number) => string;
	/** A date-range preset: "Last 7 days", "This month", "Last 3 complete months". */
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
	allTime: string;
	grains: Record<"hour" | "day" | "week" | "month" | "quarter" | "year", string>;
	kinds: Record<string, string>;
	topValues: (n: number) => string;
	keepTop: string;
	rankBy: string;
	rankMost: string;
	rankFewest: string;
	groupRest: string;
	comparedWith: (period: "previous_period" | "previous_year") => string;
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
	/** Under the chart kinds: which dashboard filters the widget will follow. */
	followsFilters: (labels: readonly string[]) => string;
	/** The grip that reorders a group. */
	reorder: string;
	// Editing a dashboard.
	edit: string;
	/** Over a dashboard being edited: who sees the changes. */
	editing: string;
	publish: string;
	discard: string;
	addWidget: string;
	addToDashboard: string;
	/** Screen-reader names of a tile's Edit and Remove, which say which tile. */
	editWidget: (title: string) => string;
	removeWidget: (title: string) => string;
	/** After Remove, in the draft bar, beside Undo. */
	removedWidget: (title: string) => string;
	undo: string;
	discardAsk: string;
	keepEditing: string;
	/** Draft refusals, in words that say what to do. */
	draftChanged: string;
	draftClosed: string;
	replayRefused: (reason: string) => string;
};

export const ENGLISH: Messages = {
	other: "Other",
	total: "Total",
	empty: "None",
	noValue: "–",
	loading: "Loading",
	noAccess: "You don't have access to this data",
	noData: "No data for this range",
	noRows: "No rows",
	dashboardFailed: "This dashboard could not be loaded.",
	rowsFailed: "These rows could not be loaded.",
	rows: "Rows",
	close: "Close",
	showMore: "Show more",
	reset: "Reset",
	rowsBehind: (title) => `Rows behind ${title}`,
	notFilteredBy: (controls) => `Not filtered by ${controls.join(", ")}`,
	firstRows: (count) => `Showing the first ${count} rows`,
	range: ({ last, unit, includeCurrent }) => {
		if (last === 1 && includeCurrent) return `This ${unit}`;
		const plural = last === 1 ? unit : `${unit}s`;
		return `Last ${last} ${includeCurrent ? "" : "complete "}${plural}`;
	},
	untitledWidget: "Untitled widget",
	save: "Save",
	cancel: "Cancel",
	measure: "Measure",
	add: "+ Add",
	overTime: "Over time",
	groupBy: "Group by",
	filters: "Filters",
	calculations: "Calculations",
	searchFields: "Search measures and fields",
	pickMeasure: "Pick a measure to see a chart",
	pickMeasureHint: "Counts, sums, averages: anything listed on the left.",
	noGroups: "Nothing yet. Add a field to split it.",
	noFilters: "Every row you can see.",
	noCalculations: "Share, change or difference.",
	allTime: "No breakdown",
	grains: {
		hour: "hour",
		day: "day",
		week: "week",
		month: "month",
		quarter: "quarter",
		year: "year",
	},
	kinds: { number: "Number", line: "Line", bar: "Bar", table: "Table" },
	topValues: (n) => `top ${n}`,
	keepTop: "Keep the top",
	rankBy: "Rank by",
	rankMost: "most",
	rankFewest: "fewest",
	groupRest: "Group the rest as Other",
	comparedWith: (period) =>
		period === "previous_year" ? "vs the same time last year" : "vs the previous period",
	presets: {
		share: "Share of total",
		bucketShare: "Share of each period",
		change: "Change vs previous period",
		difference: "Difference",
	},
	is: "is",
	isNot: "is not",
	addFilter: "Add filter",
	data: "Data",
	rowCount: (n) => `${n} ${n === 1 ? "row" : "rows"}`,
	remove: "Remove",
	formats: { number: "Number", percent: "%", currency: "Money", duration: "Duration" },
	name: "Name",
	showsAs: "Shows as",
	startsNew: "starts a new widget",
	widgetTitle: "Widget title",
	chartKinds: "Chart",
	pickerHint: "↑↓ to move · Enter to add · Esc to close",
	searchValues: "Search values",
	moreRows: (n) => `${n} more`,
	options: "Options",
	copyJson: "Copy as JSON",
	copied: "Copied",
	refOf: { total: "all rows", bucket: "its period", previous: "previous period" },
	removedCalcs: (names) =>
		`Removed ${names.join(", ")}: a change compares the whole range with the one before, so it needs no breakdown and a comparison.`,
	followsFilters: (labels) =>
		labels.length === 0
			? "On the dashboard: no dashboard filter applies to it."
			: `On the dashboard: follows its ${labels.join(", ")} ${labels.length === 1 ? "filter" : "filters"}.`,
	reorder: "Drag, or use the arrow keys, to reorder",
	edit: "Edit",
	editing: "Editing. Only you see these changes until you publish.",
	publish: "Publish",
	discard: "Discard",
	addWidget: "+ Add widget",
	addToDashboard: "Add to dashboard",
	editWidget: (title) => `Edit ${title}`,
	removeWidget: (title) => `Remove ${title}`,
	removedWidget: (title) => `Removed ${title}.`,
	undo: "Undo",
	discardAsk: "Discard your changes? They can't be recovered.",
	keepEditing: "Keep editing",
	draftChanged: "Your draft changed in another tab. It has been reloaded; make that change again.",
	draftClosed: "This draft was closed. Start editing again.",
	replayRefused: (reason) => `${reason} Discard your draft and make the change again.`,
};

/** What formatting reads besides a cell and its column: the locale, and the words to show. */
export type CellFormat = { locale?: string | undefined; messages?: Messages };
