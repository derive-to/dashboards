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
};

/** What formatting reads besides a cell and its column: the locale, and the words to show. */
export type CellFormat = { locale?: string | undefined; messages?: Messages };
