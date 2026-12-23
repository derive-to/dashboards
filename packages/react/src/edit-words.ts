import type { At } from "@derive-to/dashboards-core";
import type { ColumnType, SortBy } from "./kinds/types";

/** The words of editing in place: saving, adding, arranging and the steps taken. */
export type EditMessages = {
	/** Two windows of one person changed the same thing: said beside what to do about it. */
	draftBoth: string;
	/** An edit waits, and the draft it was made on is gone. */
	draftGone: string;
	startNewDraft: string;
	stopEditing: string;
	/** A draft kept in a form this release cannot read: its steps, and what can be done with it. */
	draftUnreadable: string;
	copyDraft: string;
	dashboardCopied: string;
	openCopy: string;
	/** Steps a copy could not take. */
	stepsLeftOut: (count: number) => string;
	stackLeft: string;
	stackRight: string;
	keepThis: string;
	keepOther: string;
	/** Leaves the tile being edited in place. */
	done: string;
	doneWith: (title: string) => string;
	/** A group of the Add panel for the builder's charts, and the builder as it names it. */
	charts: string;
	chart: string;
	/** The queries of a kind that asks more than one. */
	queries: string;
	/** The steps of a draft, and the line that goes back to before them all. */
	steps: string;
	beforeSteps: string;
	/** The draft as its readers will see it, and back to editing. */
	previewDraft: string;
	keepEditing: string;
	/** A tile's menu, its row's grip, and the bar over several tiles picked together. */
	arrangeWidget: (title: string) => string;
	width: string;
	widthOf: (columns: number) => string;
	sameWidths: string;
	moveRow: (n: number) => string;
	moveRowUp: string;
	moveRowDown: string;
	duplicate: string;
	addBelow: string;
	select: string;
	deselect: string;
	deselectAll: string;
	selected: (n: number) => string;
	moveTo: string;
	moveToTab: (title: string) => string;
	/** The edit bar's menu: the whole dashboard's. */
	dashboardOptions: string;
	dashboardFilters: string;
	/** The parts of the panel that edits those: the bar viewers have, dates, zone, and each source's own filter. */
	barFilters: string;
	dashboardDates: string;
	dashboardZone: string;
	sourceFilters: (source: string) => string;
	arrangeRows: string;
	arrangeColumns: (n: number) => string;
	/** What a table's heading opens while it is edited. */
	columnOptions: (column: string) => string;
	sortColumn: (type: ColumnType, way: SortBy["way"]) => string;
	sortNone: string;
	moveColumnLeft: string;
	moveColumnRight: string;
	hideColumn: string;
	showColumn: (column: string) => string;
	addMeasureColumn: string;
	addGroupColumn: string;
	removeColumn: string;
	/** Opens the builder. */
	editData: string;
	/** The dashboard's description, as a field and while it is empty. */
	dashboardDescription: string;
	/** A value two people both changed: what it is, by its name on the document. */
	clashOf: (at: At) => string;
	clashWas: string;
	clashYours: string;
	clashTheirs: string;
	/** Under Publish while a value both changed has no pick. */
	pickFirst: string;
	/** A value that is not set, and a yes or no. */
	none: string;
	yes: string;
	no: string;
};

/** An option's name as words: "keepDateRange" is "keep date range". */
const spaced = (name: string) => name.replaceAll(/([a-z])([A-Z])/gu, "$1 $2").toLowerCase();

const WIDGET_PARTS: Record<string, string> = {
	title: "title",
	kind: "chart type",
	description: "description",
	queries: "data",
};

const SCOPE_PARTS: Record<string, string> = { dateRange: "dates", timezone: "time zone" };

/** What each part of a dashboard is called, by the part of its place after it. */
const PARTS: Record<string, (id: string) => string> = {
	meta: (id) => `dashboard ${id}`,
	tabs: () => "tab name",
	controls: () => "filter",
	scope: (id) => SCOPE_PARTS[id] ?? "filters",
};

function clashInEnglish([part = "", id = "", name = "", ...inner]: At): string {
	if (part === "widgets") return WIDGET_PARTS[name] ?? inner.map((key) => spaced(key)).join(" · ");
	return PARTS[part]?.(id) ?? spaced(inner.at(-1) ?? name);
}

export const ENGLISH_EDIT: EditMessages = {
	draftBoth: "You also changed this in another window.",
	draftGone: "This draft was closed in another window. Your last change is not saved.",
	startNewDraft: "Start a new draft",
	stopEditing: "Stop editing",
	draftUnreadable: "This draft cannot be opened",
	copyDraft: "Copy to a new dashboard",
	dashboardCopied: "Copied",
	openCopy: "Open the copy",
	stepsLeftOut: (count) => `${String(count)} ${count === 1 ? "step" : "steps"} could not be copied`,
	stackLeft: "Stack left",
	stackRight: "Stack right",
	keepThis: "Keep this one",
	keepOther: "Keep the other",
	done: "Done",
	doneWith: (title) => (title === "" ? "Done" : `Done editing ${title}`),
	charts: "Charts",
	chart: "Chart",
	queries: "Queries",
	steps: "Steps",
	beforeSteps: "Before your changes",
	previewDraft: "Preview",
	keepEditing: "Keep editing",
	arrangeWidget: (title) => `Arrange ${title}`,
	width: "Width",
	widthOf: (columns) =>
		({ 3: "A quarter", 4: "A third", 6: "Half", 12: "Full width" })[columns] ??
		`${String(columns)} columns`,
	sameWidths: "Same widths in this row",
	moveRow: (n) => `Move row ${String(n)}`,
	moveRowUp: "Move up",
	moveRowDown: "Move down",
	duplicate: "Duplicate",
	addBelow: "Add widget below",
	select: "Select",
	deselect: "Deselect",
	deselectAll: "Deselect all",
	selected: (n) => `${String(n)} selected`,
	moveTo: "Move to",
	moveToTab: (title) => `Move to ${title}`,
	dashboardOptions: "More",
	dashboardFilters: "Filters and dates",
	barFilters: "Filter bar",
	dashboardDates: "Dates",
	dashboardZone: "Time zone",
	sourceFilters: (source) => `${source} filters`,
	arrangeRows: "Arrange in rows",
	arrangeColumns: (n) => `Arrange in ${String(n)} columns`,
	columnOptions: (column) => `${column}, column options`,
	sortColumn: (type, way) => {
		if (type === "text" || type === "yes-no")
			return way === "ascending" ? "Sort A to Z" : "Sort Z to A";
		if (type === "time") return way === "ascending" ? "Sort oldest first" : "Sort newest first";
		return way === "ascending" ? "Sort lowest first" : "Sort highest first";
	},
	sortNone: "Clear sort",
	moveColumnLeft: "Move left",
	moveColumnRight: "Move right",
	hideColumn: "Hide",
	showColumn: (column) => `Show ${column}`,
	addMeasureColumn: "Add measure",
	addGroupColumn: "Add group",
	removeColumn: "Remove",
	editData: "Edit data",
	dashboardDescription: "Description",
	clashOf: clashInEnglish,
	clashWas: "It was",
	clashYours: "Yours",
	clashTheirs: "Theirs",
	pickFirst: "Pick one for each change you both made.",
	none: "None",
	yes: "Yes",
	no: "No",
};
