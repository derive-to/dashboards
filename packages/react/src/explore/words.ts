import type { DateRange } from "@derive-to/dashboards-core";
import type { GroupMode } from "../builder/filter-tree";

/** The words of Explore and of a tile's Explore action. Part of `Messages`. */
export type ExploreMessages = {
	/** A tile's action that opens the chart in Explore, and its name for a screen reader. */
	explore: string;
	exploreTile: (title: string) => string;
	/** Explore's page, for a screen reader: "Explore". */
	explorePage: string;
	/** The header's actions. */
	exploreAdd: string;
	exploreCopyLink: string;
	exploreStartOver: string;
	exploreSaveToTile: string;
	/** While Save to tile writes. */
	exploreSaving: string;
	/** What came from the dashboard and did not come along: "Not carried over: Region filter." */
	notCarried: (names: readonly string[]) => string;
	/** A filter by its label in that line: "Region filter". */
	notCarriedPick: (label: string) => string;
	/** A lock on another source in that line: "the lock on invoices". */
	notCarriedLock: (source: string) => string;
	/** The dashboard's own time zone in that line: "the dashboard's time zone (Pacific/Auckland)". */
	notCarriedZone: (zone: string) => string;
	/** Copy link. */
	exploreLinkCopied: string;
	exploreCopyByHand: string;
	exploreTooLarge: string;
	/** The Add to dashboard panel. */
	exploreAddTitle: string;
	exploreSearch: string;
	exploreNewDashboard: string;
	exploreNewTitle: string;
	exploreCreate: string;
	exploreNoMatch: string;
	exploreLoading: string;
	exploreListFailed: string;
	exploreTryAgain: string;
	exploreAdding: string;
	/** Under the list: a tile reads its dashboard's dates, which may not be the chart's. */
	exploreFollowsDates: string;
	/** Why a pick was refused, beside its row. */
	exploreCannotEdit: string;
	exploreRemoved: string;
	exploreOutOfDate: string;
	/** Save to tile refused. */
	exploreTileGone: string;
	exploreNoStore: string;
	/** Explore's page could not be loaded (said by a host that draws it, such as the Vue one). */
	exploreFailed: string;
	/** Before a question: the heading, the line under it, and the browse card. */
	exploreAsk: string;
	exploreAskLine: string;
	exploreNumbers: string;
	exploreSearchNumbers: string;
	exploreNoNumber: string;
	/** In the browse card where the viewer's listing holds no number, and where it could not be read. */
	exploreNoNumbers: string;
	exploreNumbersFailed: string;
	/** The heading over the host's charts to start from (`starts`). */
	exploreStarts: string;
	/** The title field's name, for a screen reader. */
	exploreTitle: string;
	/** Where the chart came from: "From Customer health · the Save rate tile", or without names. */
	exploreFrom: string;
	exploreFromTile: (widget: string) => string;
	exploreFromSomewhere: string;
	/**
	 * The sentence. Its parts come in a fixed order in this version: "Show [number] [grain]
	 * <lead> [dates] split by [field]", then "Only [condition] [+ Filter]". Translate the words;
	 * the order stays.
	 */
	exploreShow: string;
	exploreAnd: string;
	exploreANumber: string;
	exploreInTotal: string;
	/** A number with a filter of its own, given its label: "Tasks (filtered)". */
	exploreFilteredNumber: (label: string) => string;
	/** A grain in the sentence, given the grain's word: "by week". */
	exploreByGrain: (grain: string) => string;
	/** The word before the dates, which goes with them: "over the", "from"; "" for none. */
	exploreRangeLead: (range: DateRange) => string;
	exploreSplitBy: string;
	exploreNothing: string;
	exploreOnly: string;
	exploreAddFilter: string;
	/** "+ Filter" for a screen reader. */
	exploreAddFilterName: string;
	/** A group of conditions as one pick: "Any of 3 conditions". */
	exploreGroup: (mode: GroupMode, count: number) => string;
	/** What a pick is called for a screen reader, by its role: "Number", "Dates". */
	explorePickRoles: Record<"measure" | "grain" | "range" | "split" | "filter", string>;
	/** A pick for a screen reader: what it is and what it holds, "Number: Save rate". */
	explorePick: (role: string, text: string) => string;
	/** The menus' headings and entries. */
	exploreOverTime: string;
	exploreInTotalItem: string;
	/** An entry that splits or breaks down by a grain or a field: "By week", "By status". */
	exploreBy: (word: string) => string;
	exploreDates: string;
	exploreCustom: string;
	exploreSplitHeading: string;
	exploreNothingItem: string;
	exploreSplitSecond: string;
	exploreAddNumber: string;
	/** Beside another source's name in the number menu: picking one of its numbers asks anew. */
	exploreStartsNew: string;
	/** Under a search of the fields to split by that finds none. */
	exploreNoField: string;
	exploreRemove: string;
	/** In a condition's popover: the whole filter, with how its parts match. */
	exploreAllFilters: string;
	/** The button that keeps a condition's changed test: "Update filter". */
	exploreUpdateFilter: string;
	/** The result's bar and foot. */
	exploreDrawnAs: string;
	exploreShownAs: string;
	exploreChart: string;
	exploreTable: string;
	exploreMore: string;
	exploreOptions: string;
	exploreBreakDown: string;
	/** The sections of Options that are Explore's own names for the builder's. */
	exploreDatesSection: string;
	exploreLooks: string;
	exploreDescription: string;
	exploreClose: string;
	/** Between two facts in the line under the title: " · ". */
	exploreBetween: string;
};

/**
 * The word before a range in the sentence, as English reads it: none before one unit, which
 * reads on its own ("by day this month", "by hour yesterday").
 */
function rangeLead(range: DateRange): string {
	if ("from" in range) return "from";
	return range.last === 1 ? "" : "over the";
}

const GROUP_WORDS: Record<GroupMode, string> = { all: "All", any: "Any", none: "None" };

export const ENGLISH_EXPLORE: ExploreMessages = {
	explore: "Explore",
	exploreTile: (title) => `Explore ${title}`,
	explorePage: "Explore",
	exploreAdd: "Add to dashboard",
	exploreCopyLink: "Copy link",
	exploreStartOver: "Start over",
	exploreSaveToTile: "Save to tile",
	exploreSaving: "Saving…",
	notCarried: (names) => `Not carried over: ${names.join(", ")}.`,
	notCarriedPick: (label) => `${label} filter`,
	notCarriedLock: (source) => `the lock on ${source}`,
	notCarriedZone: (zone) => `the dashboard's time zone (${zone})`,
	exploreLinkCopied: "Link copied",
	exploreCopyByHand: "Copy this link:",
	exploreTooLarge: "This chart is too large for a link. Add it to a dashboard to share it.",
	exploreAddTitle: "Add to dashboard",
	exploreSearch: "Search dashboards",
	exploreNewDashboard: "New dashboard",
	exploreNewTitle: "Title of the new dashboard",
	exploreCreate: "Create and add",
	exploreNoMatch: "No dashboard matches.",
	exploreLoading: "Loading dashboards…",
	exploreListFailed: "The dashboards could not be loaded.",
	exploreTryAgain: "Try again",
	exploreAdding: "Adding…",
	exploreFollowsDates:
		"A chart on a dashboard reads the dashboard's dates. To keep its own, turn on Lock date range when you edit it.",
	exploreCannotEdit: "You can't edit this dashboard.",
	exploreRemoved: "This dashboard was removed.",
	exploreOutOfDate:
		"Your draft of this dashboard changed elsewhere, so nothing was written. Try again.",
	exploreTileGone: "That tile is no longer on the dashboard.",
	exploreNoStore: "This dashboard can't be changed here.",
	exploreFailed: "Explore could not be loaded.",
	exploreAsk: "What do you want to know?",
	exploreAskLine:
		"Pick a number. Then split it, filter it, and keep what is worth keeping on a dashboard.",
	exploreNumbers: "Numbers",
	exploreSearchNumbers: "Search numbers",
	exploreNoNumber: "No number is called that.",
	exploreNoNumbers: "There are no numbers to ask about here.",
	exploreNumbersFailed: "The numbers could not be loaded.",
	exploreStarts: "Or start from a question",
	exploreTitle: "Title",
	exploreFrom: "From",
	exploreFromTile: (widget) => `the ${widget} tile`,
	exploreFromSomewhere: "From a dashboard tile",
	exploreShow: "Show",
	exploreAnd: "and",
	exploreANumber: "a number",
	exploreInTotal: "in total",
	exploreFilteredNumber: (label) => `${label} (filtered)`,
	exploreByGrain: (grain) => `by ${grain}`,
	exploreRangeLead: rangeLead,
	exploreSplitBy: "split by",
	exploreNothing: "nothing",
	exploreOnly: "Only",
	exploreAddFilter: "+ Filter",
	exploreAddFilterName: "Add a filter",
	exploreGroup: (mode, count) =>
		`${GROUP_WORDS[mode]} of ${String(count)} ${count === 1 ? "condition" : "conditions"}`,
	explorePickRoles: {
		measure: "Number",
		grain: "Time",
		range: "Dates",
		split: "Split",
		filter: "Filter",
	},
	explorePick: (role, text) => `${role}: ${text}`,
	exploreOverTime: "Over time",
	exploreInTotalItem: "In total",
	exploreBy: (word) => `By ${word}`,
	exploreDates: "Dates",
	exploreCustom: "Custom…",
	exploreSplitHeading: "Split by",
	exploreNothingItem: "Nothing",
	exploreSplitSecond: "Split by a second field",
	exploreAddNumber: "Add another number",
	exploreStartsNew: "starts a new question",
	exploreNoField: "No field is called that.",
	exploreRemove: "Remove",
	exploreAllFilters: "All filters",
	exploreUpdateFilter: "Update filter",
	exploreDrawnAs: "Drawn as",
	exploreShownAs: "Shown as",
	exploreChart: "Chart",
	exploreTable: "Table",
	exploreMore: "More",
	exploreOptions: "Options",
	exploreBreakDown: "Break it down",
	exploreDatesSection: "Dates",
	exploreLooks: "How it looks",
	exploreDescription: "Description",
	exploreClose: "Close",
	exploreBetween: " · ",
};
