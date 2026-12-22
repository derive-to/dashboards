import { DRILL_REASONS, type DrillReason } from "@derive-to/dashboards-core";
import { ENGLISH_CELL } from "../format";

export const RECORD_PAGES = {
	previous: "Previous page",
	next: "Next page",
	range: (first: string, last: string, loaded: string, total?: string) =>
		`Rows ${first}–${last} · ${total === undefined ? loaded : `${loaded} of ${total}`} loaded`,
};

/** Every word the drill panel shows; `ENGLISH_DRILL` holds the defaults. */
export type DrillMessages = {
	/** The panel's name, over the path. */
	drillTitle: string;
	/** The views. */
	drillViews: Record<"breakdown" | "trend" | "items" | "explanation", string>;
	/** Back one step; at the root, back to the dashboard. */
	drillBack: string;
	/** A breadcrumb that steps back to the tile itself. */
	drillRoot: (title: string) => string;
	/** "36 orders" beside the value, when the rows and the value differ. */
	drillRows: (count: string) => string;
	/** "396 tasks with Hours (57 without)": a value that counts only rows with its field set. */
	drillWith: (rows: string, operand: string, without: string | undefined) => string;
	/** A metric denominator identified by its own name. */
	drillMetricTotal?: (metric: string) => string;
	/** "42% of the total" for a first step, "39% of Open" deeper. */
	drillShare: (percent: string, of: string | undefined) => string;
	/**
	 * A first step's share with the chart's total written out: "45% of this chart's total of
	 * 3,221". Never a noun for the total: a count with a condition ("Times picked") counts some
	 * of the source's rows, and the source's noun would name all of them.
	 */
	drillShareOfChart?: (percent: string, total: string) => string;
	/**
	 * Under the share's bar, what the share is a share of. A first step's, with the chart's total
	 * written out: "of 3,654 in this chart" (never a noun for the total, as `drillShareOfChart`).
	 * A deeper step's, or a total with no amount to write: "of Canceled", "of the tile total".
	 */
	drillOfChart?: (total: string) => string;
	drillOfWhole?: (whole: string | undefined) => string;
	/** The head of a Breakdown's share column. */
	drillShareHead?: string;
	/** Beside a step's field, its place among the marks beside it in its tile: "2 of 8". */
	drillBesideAt?: (at: string, count: string) => string;
	/** The buttons to the mark before it and the mark after. */
	drillBesidePrevious?: string;
	drillBesideNext?: string;
	/** The value now differs from the one the chart was drawn with (same viewer only). */
	drillMoved: (now: string, then: string) => string;
	/** Reload the drill. */
	drillRefresh: string;
	/** A link drawn by another viewer: the counts are this viewer's own. */
	drillYours: (noun: string) => string;
	/** A link whose step this viewer may not open: never how many rows. */
	drillOmitted: string;
	/** A mark of the period before: "Before · Sep 15 to Oct 14". */
	drillEarlier: (range: string, days?: number) => string;
	/** Under a mark that opens: what a click does. */
	drillHint: string;
	/** A Breakdown's field picker. */
	drillBy: string;
	/** The same, in a word, before the fields laid out as buttons: "By". */
	drillByShort?: string;
	/** The menu of the fields a line of them had no room for: "More". */
	drillMoreFields?: string;
	/** Accessible action name on a table group that opens a comparison. */
	drillCompareGroup?: (group: string) => string;
	/** Heading under the selected group, for example "Grouped by Coupon". */
	drillGroupedBy?: (field: string) => string;
	drillRecordPages?: typeof RECORD_PAGES;
	/** "Showing 12 of 36", or "Showing 12" when the total is not known. */
	drillShowing: (shown: number, total?: string) => string;
	drillSort: Record<"records" | "value" | "count", string>;
	/** The records order in words: "newest first", "oldest first", "by Priority". */
	drillSorted: (field: string, dir: "asc" | "desc", time: boolean) => string;
	drillList: string;
	drillTable: string;
	/** An empty Items list. */
	drillNoItems: string;
	/** An empty Breakdown or Over time: no group to show. */
	drillNoGroups: string;
	/** A Breakdown search that matched nothing. */
	drillNoMatch: string;
	drillFailed: string;
	drillRetry: string;
	/** The drill's link no longer opens (the server restarted, the dashboard changed). */
	drillStale: string;
	/** Close the out-of-date drill. */
	drillStaleClose: string;
	/** A screen-reader name for a mark that opens: "Open, 36. Open what is behind it." */
	drillMark: (label: string) => string;
	/** A row in a list with no title field: "Task 4123" by its id, else "Task 3" by its place. */
	drillUntitled: (n: number | string, noun?: string) => string;
	/** A formula's parts. */
	drillOperands: string;
	/** Where a part of a formula is read: the row itself, the whole chart, its time point, the period before. */
	drillScope: Record<"row" | "total" | "bucket" | "previous", string>;
	/** A row, or rows, when the source names none: "rows". */
	drillNoun: (n: number) => string;
	/** A group in a Breakdown of the change: "36, was 30, +6". */
	drillChange: (now: string, before: string, change: string) => string;
	/** The header of a Breakdown of the change: "202 vs 169, +33". */
	drillVersus: (before: string, change: string) => string;
	/**
	 * A Breakdown of the change's column heads, where its periods are not known: "Now", "Before";
	 * and the change's own ("Change"). Where they are known, the periods head the columns.
	 */
	drillNowHead?: string;
	drillBeforeHead?: string;
	drillChangeHead?: string;
	/** How the change column is ordered, by absolute movement. */
	drillLargestMoveFirst?: string;
	/** The search in a Breakdown's field. */
	drillSearch: string;
	/** A ratio's Items: only the rows its numerator counts, "Only Won (12)". */
	drillOnly: (numerator: string, count: string) => string;
	/** Why a chart's later marks do not open. */
	drillCut: string;
	/** A number's value in the period before: "Before: 30". */
	drillBefore: (value: string) => string;
	/**
	 * A number tile's change against the period before, in parts: which way it moved, said to a
	 * screen reader beside the arrow ("up", "down"); a rate's change in points ("2.2 pts"); what
	 * it moved from ("from 3,189"); that with the period's length when it is the period just
	 * before ("3,189 in the 13 weeks before"); and no change.
	 */
	changeUp: string;
	changeDown: string;
	/**
	 * A change for the better or the worse, where the model or the query says which way is
	 * better: said beside the change, so its colour is never the only thing that says it.
	 */
	changeBetter: string;
	changeWorse: string;
	changePoints: (size: string) => string;
	/** A move too small to write, by the least that is written: "less than 0.01 pts". */
	changeUnder: (least: string) => string;
	/**
	 * The line under a headline number when it moved, as it is seen after its arrow: how far
	 * (`size`), from what (`was`), and over which period when that is the one just before
	 * (`days`, its length). A whole sentence, so a language can put its parts in its own order;
	 * the size is set apart wherever the sentence puts it.
	 */
	/** `none` when it moved from nothing: "1,500 from none in the 90 days before". */
	changeSeen: (moved: {
		size: string;
		was: string;
		days: number | undefined;
		none?: true;
	}) => string;
	/**
	 * The same line in words alone, for a screen reader: which way it went too, the exact
	 * change (`exact`, "+462") when the size is not it already, and whether that was for the
	 * better or the worse (`better`) when the column says which way is better.
	 */
	changeSaid: (moved: {
		way: "up" | "down";
		size: string;
		exact: string | undefined;
		was: string;
		days: number | undefined;
		none?: true;
		better?: "better" | "worse";
	}) => string;
	/** The line when the number did not move. */
	changeNone: (same: { was: string; days: number | undefined }) => string;
	/** A step that is the whole of the period before, in the breadcrumb. */
	drillPeriodBefore: string;
	/** The Items table's first column when the source names no noun. */
	drillItem: string;
	/** A group with no value of its field: "No Assignee". */
	drillNone: (field: string) => string;
	/** Other of one field in a breadcrumb: "Other priority". */
	drillOtherOf: (field: string) => string;
	/** A time point in a breadcrumb: "Week of Nov 9". */
	tableComparePeriod?: (dates: string) => string;
	tableDotScale?: (column: string, start: string, end: string, tick?: string) => string;
	tableLimitedGroups?: (shown: number) => string;
	drillWeekOf: (date: string) => string;
	/** A true or false value in a list or table. */
	drillYes: string;
	drillNo: string;
	/** A percentile's marker row: "90% are below 4 h". */
	drillPercentile: (p: number, value: string) => string;
	/** Over time: the range drawn and its grain picker. */
	drillRange: (from: string, to: string) => string;
	/** Distinguishes a bounded trend from an all-time headline. */
	drillTrendWindow?: (period: string) => string;
	drillGrains: Record<"minute" | "hour" | "day" | "week" | "month" | "quarter" | "year", string>;
	/** Why a view cannot show, by its code. */
	drillReasons: Record<DrillReason, string>;
	/** Open the widget behind the drill in the builder (editing only). */
	drillOpenInBuilder: string;
	/** On a phone, a tap first shows the value and this button. */
	drillSee: (count: string) => string;
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const compareGroupLabel = (group: string) => `${group} · Compare groups`;

export const trendWindowLabel = (period: string) =>
	`Chart covers ${period}. The total above covers all dates.`;

/**
 * What is said in brackets after a change's size: its exact amount where the size is not it,
 * and whether it was for the better or the worse ("(+462, better)"); nothing where neither is.
 */
function aside(exact: string | undefined, better: "better" | "worse" | undefined): string {
	const said = [exact, better].filter((part) => part !== undefined);
	return said.length === 0 ? "" : ` (${said.join(", ")})`;
}

/** What a number moved from, and over which period when that is the one just before: "from 3,189 in the 13 weeks before". */
const fromBefore = (was: string, days: number | undefined) =>
	days === undefined ? `from ${was}` : `from ${was} ${spanBefore(days)}`;

/** The period just before, by its length: whole weeks where it is, else days. */
function spanBefore(days: number): string {
	if (days === 1) return "the day before";
	if (days === 365 || days === 366) return "in the year before";
	if (days % 7 === 0 && days >= 14) return `in the ${String(days / 7)} weeks before`;
	return `in the ${String(days)} days before`;
}

export const TABLE_WORDS = {
	tableComparePeriod: (dates: string) => `Change from ${dates}`,
	tableDotScale: (column: string, start: string, end: string, tick?: string) =>
		`${column} scale ${start}–${end}${tick === undefined ? "" : ` · All rows tick ${tick}`}`,
	tableLimitedGroups: (shown: number) =>
		`${String(shown)} groups shown. The total includes the remaining groups.`,
};

export const ENGLISH_DRILL: Required<DrillMessages> = {
	drillTitle: "Analysis",
	drillViews: {
		breakdown: "Breakdown",
		trend: "Over time",
		items: "Records",
		explanation: "Explanation",
	},
	drillBack: "Back",
	drillRoot: (title) => title,
	drillRows: (count) => `${count} rows`,
	drillWith: (rows, operand, without) =>
		`${rows} with ${operand}${without === undefined ? "" : ` (${without} without)`}`,
	drillMetricTotal: (metric) => `the total for “${metric}”`,
	drillShare: (percent, of) => `${percent} of ${of ?? "the tile total"}`,
	drillShareOfChart: (percent, total) => `${percent} of this chart's total of ${total}`,
	drillOfChart: (total) => `of ${total} in this chart`,
	drillOfWhole: (whole) => `of ${whole ?? "the tile total"}`,
	drillShareHead: "Share",
	drillBesideAt: (at, count) => `${at} of ${count}`,
	drillBesidePrevious: "Previous",
	drillBesideNext: "Next",
	drillMoved: (now, then) => `${now} now, ${then} when the chart loaded`,
	drillRefresh: "Refresh",
	drillYours: (noun) => `Counts include only ${noun} you can see.`,
	drillOmitted: "Part of this link was left out.",
	drillEarlier: (range, days) =>
		days === undefined
			? `The period before · ${range}`
			: `${days === 1 ? "The day before" : `The ${String(days)} days before`} · ${range}`,
	drillHint: "Open details",
	drillBy: "Break down by",
	drillByShort: "By",
	drillMoreFields: "More",
	drillCompareGroup: compareGroupLabel,
	drillGroupedBy: (field) => `Grouped by ${field}`,
	drillRecordPages: RECORD_PAGES,
	drillShowing: (shown, total) =>
		total === undefined ? `Showing ${String(shown)}` : `Showing ${String(shown)} of ${total}`,
	drillSort: { records: "in record order", value: "highest first", count: "most rows first" },
	drillSorted: (field, dir, time) =>
		time ? (dir === "desc" ? "newest first" : "oldest first") : `by ${field}`,
	drillList: "Summary",
	drillTable: "All fields",
	drillNoItems: "No matching records.",
	drillNoGroups: "Nothing to show here.",
	drillNoMatch: "No values match the search.",
	drillFailed: "Couldn't load.",
	drillRetry: "Try again",
	drillStale: "This view is out of date.",
	drillStaleClose: "Close it",
	drillMark: (label) => `${label}. Open what is behind it.`,
	drillUntitled: (n, noun) => `${noun === undefined ? "Row" : capital(noun)} ${String(n)}`,
	drillOperands: "Made of",
	drillScope: {
		row: "here",
		total: "of the whole chart",
		bucket: "of this time point",
		previous: "in the period before",
	},
	drillNoun: (n) => (n === 1 ? "row" : "rows"),
	drillChange: (now, before, change) => `${now}, was ${before}, ${change}`,
	drillVersus: (before, change) => `vs ${before}, ${change}`,
	drillNowHead: "Now",
	drillBeforeHead: "Before",
	drillChangeHead: "Change",
	drillLargestMoveFirst: "largest move first",
	drillSearch: "Search",
	drillOnly: (numerator, count) => `Only ${numerator} (${count})`,
	drillBefore: (value) => `Before: ${value}`,
	changeUp: "up",
	changeDown: "down",
	changeBetter: "better",
	changeWorse: "worse",
	changePoints: (size) => `${size} ${/^[+\u2212-]?1$/u.test(size) ? "pt" : "pts"}`,
	changeUnder: (least) => `less than ${least}`,
	changeSeen: ({ size, was, days, none }) => `${size} ${fromBefore(none ? "none" : was, days)}`,
	changeSaid: ({ way, size, exact, was, days, none, better }) =>
		`${way} ${size}${aside(exact, better)} ${fromBefore(none ? "none" : was, days)}`,
	changeNone: ({ was, days }) => `No change ${fromBefore(was, days)}`,
	drillPeriodBefore: "The period before",
	drillItem: "Item",
	drillCut: "Only the first rows of this answer open; narrow the filters to open the rest.",
	drillNone: ENGLISH_CELL.drillNone,
	drillOtherOf: (field) => `Other ${field.toLowerCase()}`,
	...TABLE_WORDS,
	drillWeekOf: (date) => `Week of ${date}`,
	drillYes: ENGLISH_CELL.drillYes,
	drillNo: ENGLISH_CELL.drillNo,
	drillPercentile: (p, value) => `${String(p)}% are at or below ${value}`,
	drillTrendWindow: trendWindowLabel,
	drillRange: (from, to) => `${from} to ${to}`,
	drillGrains: {
		minute: "Minute",
		hour: "Hour",
		day: "Day",
		week: "Week",
		month: "Month",
		quarter: "Quarter",
		year: "Year",
	},
	drillReasons: { ...DRILL_REASONS },
	drillOpenInBuilder: "Open in builder",
	drillSee: () => "View details",
};
