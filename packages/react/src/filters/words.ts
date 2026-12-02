/** Every word the filter bar shows. Pass any of them as `messages.filterBar` to the provider. */
export type FilterWords = {
	/** The button that opens the menu of every filter. */
	filter: string;
	/** The phone button that opens the sheet of every filter, with how many are set. */
	filters: (set: number) => string;
	/** The menu's search box. */
	menuPlaceholder: string;
	menuNoMatch: string;
	suggestions: string;
	fields: string;
	/** How many more filters the menu holds than the bar shows. */
	more: (count: number) => string;
	/** What the count on the Filter button counts, for its title and its name: "5 more filters". */
	moreFilters: (count: number) => string;
	search: (label: string) => string;
	searching: string;
	noMatch: (label: string, query: string) => string;
	anyValue: string;
	selected: (count: number) => string;
	clear: string;
	isWord: string;
	isNotWord: string;
	isAnyOf: string;
	isNoneOf: string;
	operator: (label: string, now: string) => string;
	changeValues: (label: string, values: string) => string;
	remove: (label: string) => string;
	filterBy: (label: string) => string;
	/** No date picked: each widget keeps the range it was built with. */
	widgetDates: string;
	/** What a screen reader hears in place of the dates while the tiles' answers are on their way. */
	datesLoading: string;
	/**
	 * What a screen reader hears for the dates the dashboard shows with nothing picked, so they
	 * are not taken for a pick: "showing Aug 23 to Nov 20".
	 */
	datesShowing: (dates: string) => string;
	customRange: string;
	pickDays: string;
	previousMonth: string;
	nextMonth: string;
	daysIn: (zone: string) => string;
	dashboardZone: string;
	apply: string;
	min: string;
	max: string;
	to: string;
	notNumbers: string;
	minOverMax: string;
	yourView: string;
	fromLink: string;
	undo: string;
	done: string;
	set: string;
	keys: { pick: string; removeLast: string; close: string };
	/** A chip's field segment, for screen readers. */
	field: (label: string) => string;
	/** Default words for empty and yes-or-no values (a host's `formatValue` comes first). */
	none: string;
	emptyText?: string;
	yes: string;
	no: string;
	/** The Undo line after a removal, and after Reset. */
	removed: (labels: readonly string[]) => string;
	cleared: string;
	/** A number field's quick picks from its buckets; `unit` is "" or " h". */
	under: (n: number, unit: string) => string;
	between: (lo: number, hi: number, unit: string) => string;
	orMore: (n: number, unit: string) => string;
	/** The control takes a minimum or a maximum, not both. */
	oneBound: string;
	/** The control takes a range only: both bounds. */
	bothBounds: string;
	/** The one box of a number filter that takes an exact value. */
	value: string;
	/** Typed words the Filter menu understands: "not", words to skip, words for the date. */
	grammar: { not: readonly string[]; skip: readonly string[]; dates: readonly string[] };
	/** A list of values that could not be read. */
	valuesFailed: string;
	/** A lookup found the viewer signed out: asking again cannot pass until they sign in. */
	valuesSignedOut: string;
	/** A list with no value to pick, where nothing was typed to search by. */
	noValues: string;
	retry: string;
};

export const ENGLISH_FILTERS: FilterWords = {
	filter: "Filter",
	filters: (set) => (set === 0 ? "Filters" : `Filters · ${String(set)}`),
	menuPlaceholder: "Filter by…",
	menuNoMatch: "No field or value matches.",
	suggestions: "Suggestions",
	fields: "Fields",
	more: (count) => `+${String(count)}`,
	moreFilters: (count) => (count === 1 ? "1 more filter" : `${String(count)} more filters`),
	search: (label) => `Search ${label.toLowerCase()}…`,
	searching: "Searching… Type to narrow the list.",
	noMatch: (label, query) => `No ${label.toLowerCase()} matches “${query}”`,
	anyValue: "Any value",
	selected: (count) => `${String(count)} selected`,
	clear: "Clear",
	isWord: "is",
	isNotWord: "is not",
	isAnyOf: "is any of",
	isNoneOf: "is none of",
	operator: (label, now) => `${label} operator: ${now}. Change`,
	changeValues: (label, values) => `Change ${label}: ${values}`,
	remove: (label) => `Remove ${label} filter`,
	filterBy: (label) => `Filter by ${label}`,
	widgetDates: "Dashboard default",
	datesLoading: "loading dates",
	datesShowing: (dates) => `showing ${dates}`,
	customRange: "Custom range",
	pickDays: "Pick a first and a last day",
	previousMonth: "Previous month",
	nextMonth: "Next month",
	daysIn: (zone) => `Days in ${zone}`,
	dashboardZone: "the dashboard's time zone",
	apply: "Apply",
	min: "Min",
	max: "Max",
	to: "to",
	notNumbers: "Enter numbers only.",
	minOverMax: "The minimum must be no more than the maximum.",
	yourView: "Only you see these filters",
	fromLink: "From a link",
	undo: "Undo",
	done: "Done",
	set: "set",
	keys: { pick: "pick", removeLast: "remove last", close: "close" },
	field: (label) => `${label} filter`,
	none: "None",
	yes: "Yes",
	no: "No",
	removed: (labels) => `${labels.join(", ")} filter${labels.length > 1 ? "s" : ""} removed`,
	cleared: "Filters cleared",
	under: (n, unit) => `Under ${String(n)}${unit}`,
	between: (lo, hi, unit) => `${String(lo)} to ${String(hi)}${unit}`,
	orMore: (n, unit) => `${String(n)}${unit} or more`,
	oneBound: "Enter a minimum or a maximum, not both.",
	bothBounds: "Enter both a minimum and a maximum.",
	value: "Value",
	grammar: { not: ["not"], skip: ["is"], dates: ["date", "dates", "when", "time", "range"] },
	valuesFailed: "Could not load the values.",
	valuesSignedOut: "Sign in again to load the values.",
	noValues: "No values",
	retry: "Retry",
};
