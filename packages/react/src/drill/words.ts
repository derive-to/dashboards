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
	/** "42% of the step before". */
	drillShare: (percent: string) => string;
	/** The value now differs from the one the chart was drawn with. */
	drillMoved: (now: string, then: string) => string;
	/** Under a mark that opens: what a click does. */
	drillHint: string;
	/** A Breakdown's field picker. */
	drillBy: string;
	/** "Showing 12 of 36", or "Showing 12" when the total is not known. */
	drillShowing: (shown: number, total?: string) => string;
	drillSort: Record<"records" | "value" | "count", string>;
	drillList: string;
	drillTable: string;
	drillNoItems: string;
	drillFailed: string;
	drillRetry: string;
	/** A screen-reader name for a mark that opens: "Open, 36. Open the rows behind it." */
	drillMark: (label: string) => string;
	/** A row in a list with no title field: "Order 3" by the source's noun, else "Row 3". */
	drillUntitled: (n: number, noun?: string) => string;
	/** The share of each operand of a formula. */
	drillOperands: string;
	/** A row, or rows, when the source names none: "rows". */
	drillNoun: (n: number) => string;
	/** A group in a Breakdown of the change: "36, was 30, +6". */
	drillChange: (now: string, before: string, change: string) => string;
	/** The search in a Breakdown's field. */
	drillSearch: string;
	/** A ratio's Items: only the rows its numerator counts, "Only Won (12)". */
	drillOnly: (numerator: string, count: string) => string;
	/** Why a chart's later marks do not open. */
	drillCut: string;
	/** A number's value in the period before: "Before: 30". */
	drillBefore: (value: string) => string;
};

export const ENGLISH_DRILL: DrillMessages = {
	drillTitle: "Analysis",
	drillViews: {
		breakdown: "Breakdown",
		trend: "Over time",
		items: "Items",
		explanation: "Explanation",
	},
	drillBack: "Back",
	drillRoot: (title) => title,
	drillRows: (count) => `${count} rows`,
	drillShare: (percent) => `${percent} of the step before`,
	drillMoved: (now, then) => `${now} now, ${then} when the chart loaded`,
	drillHint: "Click to see what is behind it",
	drillBy: "Break down by",
	drillShowing: (shown, total) =>
		total === undefined ? `Showing ${String(shown)}` : `Showing ${String(shown)} of ${total}`,
	drillSort: { records: "in record order", value: "highest first", count: "most rows first" },
	drillList: "List",
	drillTable: "Table",
	drillNoItems: "No items match.",
	drillFailed: "This could not be loaded.",
	drillRetry: "Try again",
	drillMark: (label) => `${label}. Open what is behind it.`,
	drillUntitled: (n, noun) =>
		`${noun === undefined ? "Row" : noun.charAt(0).toUpperCase() + noun.slice(1)} ${String(n)}`,
	drillOperands: "Made of",
	drillNoun: (n) => (n === 1 ? "row" : "rows"),
	drillChange: (now, before, change) => `${now}, was ${before}, ${change}`,
	drillSearch: "Search",
	drillOnly: (numerator, count) => `Only ${numerator} (${count})`,
	drillBefore: (value) => `Before: ${value}`,
	drillCut: "Only the first rows of this answer open; narrow the filters to open the rest.",
};
