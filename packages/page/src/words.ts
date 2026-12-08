import type { Op, Primitive } from "@derive-to/dashboards-core";

/** The words a data page writes of its own, beside the kit's: any of them can be replaced. */
export type PageWords = {
	working: string;
	readFrom: string;
	filters: string;
	noFilters: string;
	dates: string;
	allTime: string;
	compared: string;
	fetched: (when: string, from: string) => string;
	warnings: string;
	question: string;
	noData: string;
	/** On a live page, when its host gave an element no answer and no reason. */
	noAnswer: string;
	/** On a live page, for the second element that has an id: the id is answered once. */
	sharedId: string;
	unreadable: string;
	valueTitle: (period: string, fetched: string) => string;
	op: Record<Op, string>;
	and: string;
	or: string;
	not: (clause: string) => string;
	some: (join: string, clause: string) => string;
	none: (join: string, clause: string) => string;
	yes: string;
	no: string;
	empty: string;
	moreRows: (count: number) => string;
};

export const ENGLISH_PAGE: PageWords = {
	working: "How this was worked out",
	readFrom: "Read from",
	filters: "Filters",
	noFilters: "None",
	dates: "Dates",
	allTime: "All time",
	compared: "Compared with",
	fetched: (when, from) => `Fetched ${when} from ${from}`,
	warnings: "Notes",
	question: "The question",
	noData: "No data yet. Run `derive-dashboards page fill`.",
	noAnswer: "No answer came for this.",
	sharedId: "Another element of this page has the same id.",
	unreadable: "This chart's question or answer could not be read.",
	valueTitle: (period, fetched) => `${period}. ${fetched}`,
	op: {
		equals: "is",
		notEquals: "is not",
		in: "is any of",
		notIn: "is none of",
		contains: "contains",
		notContains: "does not contain",
		startsWith: "starts with",
		gt: "is more than",
		gte: "is at least",
		lt: "is less than",
		lte: "is at most",
		between: "is between",
		set: "has a value",
		notSet: "has no value",
	},
	and: "and",
	or: "or",
	not: (clause) => `not (${clause})`,
	some: (join, clause) => `some ${join} where ${clause}`,
	none: (join, clause) => `no ${join} where ${clause}`,
	yes: "Yes",
	no: "No",
	empty: "None",
	moreRows: (count) => `and ${String(count)} more`,
};

/** A filter's value as words: text as stored, booleans as Yes and No, nothing as None. */
export function valueWords(value: Primitive, words: PageWords): string {
	if (value === null) return words.empty;
	if (typeof value === "boolean") return value ? words.yes : words.no;
	return String(value);
}
