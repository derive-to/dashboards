// The widget builder's words beyond the basics in messages.ts: custom ranges and typed filters.
import type { DisplayOptionName, DurationUnit, Grain, Op } from "@derive-to/dashboards-core";
import type { GroupMode } from "./filter-tree";
import type { FormulaProblem } from "./formula-parse";
import type { Need } from "./kind-needs";

/** The units a rolling range counts in. */
export type RangeUnit = Grain;

/** What a title that follows the widget is made of: its measures, its groups and its grain. */
export type TitleParts = { measures: readonly string[]; groups: readonly string[]; grain?: Grain };

/** A title that follows the widget, in English: "Tasks by assignee name", "Hours logged per week". */
export const englishTitle = ({ measures, groups, grain }: TitleParts) =>
	`${measures.join(", ")}${groups.length === 0 ? "" : ` by ${groups.join(" and ")}`}${grain === undefined ? "" : ` per ${grain}`}`;

export type BuilderMessages = {
	/**
	 * The title a widget takes until one is typed, from its measures' labels, its groups' (as
	 * they read in a sentence) and its grain. Left out, it is English (`englishTitle`).
	 */
	fittingTitle?: (parts: TitleParts) => string;
	/** The offer that draws a widget's dates by day, for a kind that reads no other grain. */
	byDay: string;
	/** Beside an option that names an entry: a figure typed in its place, such as a goal. */
	optionFigure: string;
	/** A scatter's trend line, as its menu offers it; one left out keeps its English. */
	fitNames?: { off: string; line: string; smooth: string };
	/** The name of the calc a typed figure becomes, by the option it is for. */
	figureName: (option: string) => string;
	/** The label of an entry's own name, typed in place. */
	entryName: string;
	/** A search of fields alone (to group or filter by). */
	searchOnlyFields: string;
	/** A measure's decimal places, and the unit its durations are written in. */
	places: string;
	durationUnit: string;
	durationUnits: Readonly<Record<DurationUnit, string>>;
	/** A group's checkbox that leaves its empty values out. */
	hideEmpty: string;
	/** The link that adds a condition to a measure's own filter. */
	measureNarrow: string;
	/** Beside a measure that has a filter of its own. */
	measureFiltered: string;
	/** The menu of a measure's statistics (Average, Median, P90) where it has several. */
	statistic: string;
	/** The label of the period a query is compared with. */
	compareWith: string;
	/** No comparison, in the menu of periods to compare with. */
	compareNone: string;
	/** Each period a query can be compared with, in that menu. */
	comparePeriods: Record<"previous_period" | "previous_year", string>;
	/** The compare menu's last choice, a count of units back, and the name of its count. */
	compareCustom: string;
	compareBack: string;
	/** The section that orders the rows and keeps the first of them. */
	sortSection: string;
	/** The label of the entry the rows are in order of. */
	orderRowsBy: string;
	/** No order of the builder's: the tile's own. */
	sortOwn: string;
	/** Which way the rows run, on its two chips. */
	sortDirs: Record<"asc" | "desc", string>;
	/** The label of how many rows are kept. */
	rowLimit: string;
	/** In the row limit's field when every row is kept. */
	rowLimitAll: string;
	/** The sort section in one line: "Tasks, highest first · first 10 rows". */
	sortSummary: (
		order: { label: string; dir: "asc" | "desc" } | undefined,
		limit?: number,
	) => string;
	/** The line under the title that says what the tile shows, and its hint. */
	description: string;
	descriptionHint: string;
	/** The chip that opens the custom range editor. */
	customRange: string;
	/** Label for the date field used to group and filter the query. */
	timeField: string;
	/** A quick range's short name on its button: "7D", "12M". */
	shortRange: (r: { last: number; unit: string }) => string;
	/** The labels of a fixed range's first and last day. */
	fromDay: string;
	toDay: string;
	/** Label for choosing the time grain, such as day or week. */
	breakdown: string;
	timeRange: string;
	/** A range that moves with today: "Last 6 months". */
	rolling: string;
	/** A range of fixed days. */
	betweenDates: string;
	last: string;
	/** A rolling range's last unit counts so far: "Including today", "Including this month so far". */
	withCurrent: (unit: RangeUnit) => string;
	/** The plural of a unit, for the unit picker: "months". */
	units: Record<RangeUnit, string>;
	/** The unit picker's name, for a screen reader. */
	unit: string;
	rangeTo: string;
	endBeforeStart: string;
	/** Each operator as the filter editor offers it: "more than", "doesn't contain". */
	ops: Record<Op, string>;
	/** A condition's test in words: "is done, review", "between 2 and 8", "is empty". */
	filterTest: (op: Op, values: readonly string[]) => string;
	/** How a group or the whole filter matches: all, any or none of its parts. */
	modes: Record<GroupMode, string>;
	/** Before the chips that say how a filter's parts match: "Match" … "all". */
	matching: string;
	addGroup: string;
	addToGroup: string;
	removeGroup: string;
	/** On hover over a part the builder cannot edit, and that part's short name. */
	keptAsWritten: string;
	keptNested: string;
	value: string;
	/** The chip that opens a formula of your own. */
	formula: string;
	/** Under a formula that reads: what it uses, and what a division by zero shows. */
	formulaUses: (names: readonly string[]) => string;
	formulaProblem: (problem: FormulaProblem) => string;
	addCalculation: string;
	/**
	 * The short name of each display option the builder sets: "Second figure", "Bars". An option
	 * left out keeps its English name.
	 */
	optionNames: Readonly<Partial<Record<DisplayOptionName, string>>>;
	/** What each display option does, the quiet line under its name; one left out keeps its English. */
	optionHelp: Readonly<Partial<Record<DisplayOptionName, string>>>;
	/** A one-entry option's first choice when the tile then picks for itself: "Automatic". */
	optionAutomatic: string;
	/** A one-entry option's first choice when the tile then shows nothing there: "None". */
	optionNone: string;
	/** Said in Options after a change cleared display options that no longer fit, by their names. */
	optionsCleared: (names: readonly string[]) => string;
	/**
	 * What each chart kind is, in a line: its chip's title, and under its sketch before a measure
	 * is picked. A kind left out, as a renderer of the host's own is, says nothing.
	 */
	kindSays: Readonly<Record<string, string>>;
	/**
	 * Over the preview, what the picked kind still asks of the widget before it draws what its
	 * name says: "A heatmap crosses two fields: one down, one across." What would give it is
	 * offered after it, one press each.
	 */
	kindNeeds: (kind: string, need: Need) => string;
	/** After the fields offered for a kind's need: opens Group by, to search every field. */
	moreFields: string;
};

/** What a kind asks for, where the kind has words of its own for it. */
const ENGLISH_NEEDS: Readonly<Record<string, string>> = {
	"line.time": "A line runs over time.",
	"area.time": "An area runs over time.",
	"multiples.time": "Small multiples run over time.",
	"bar.split": "A bar chart compares the values of a field, or periods.",
	"list.split": "A list has a row for each value of a field, or each period.",
	"multiples.split": "Small multiples draw a chart for each value of a field.",
	"parts.split": "A parts bar splits a whole by the values of a field.",
	"parts.whole": "A parts bar has no time axis: it splits the whole period.",
	"density.split":
		"A density chart spreads records: group by the field each record is, such as an account.",
	"density.whole": "A density chart has no time axis: it spreads the whole period's records.",
	"scatter.split":
		"A scatter draws a dot for each record: group by the field each record is, such as an account.",
	"scatter.whole": "A scatter has no time axis: it places the whole period's records.",
	"scatter.values": "A scatter places each record by two values: add a second measure.",
	"slope.split": "A slope chart ranks the values of a field, then and now.",
	"slope.whole":
		"A slope chart has no time axis: compare the whole period with the one before, or pick two values.",
	"interval.split": "An interval chart has a row for each value of a field.",
	"interval.whole":
		"An interval chart has no time axis: it reads each estimate over the whole period.",
	"interval.values":
		"An interval chart draws an estimate between a low and a high: add three measures, then pick the low and the high in the options.",
	"chord.whole": "A chord diagram has no time axis: it shows what moved over the whole period.",
	"chord.cross":
		"A chord diagram links two fields: group by where each amount came from, then by where it went.",
	"loom.whole": "A loom has no time axis: it shows what moved over the whole period.",
	"loom.cross":
		"A loom links two fields: group by where each amount came from, then by where it went.",
	"calendar.time":
		"A calendar draws one value by day: draw it over time by day. Fill a count's empty days with zero, so a quiet day reads as zero, not as a day with no value.",
};

/** What any kind asks for, said without its name. */
const ENGLISH_NEED: Readonly<Record<Need, string>> = {
	time: "This kind runs over time.",
	whole: "A funnel has no time axis: it draws the whole period.",
	split: "This kind compares the values of a field.",
	cross: "A heatmap crosses two fields: one down, one across.",
	steps: "A funnel draws steps: add another measure, or group by a field.",
	values: "This kind draws two values: add a second measure.",
};

const ENGLISH_OPS: Record<Op, string> = {
	equals: "is",
	in: "is",
	notEquals: "is not",
	notIn: "is not",
	contains: "contains",
	notContains: "doesn't contain",
	startsWith: "starts with",
	gt: "more than",
	gte: "at least",
	lt: "less than",
	lte: "at most",
	between: "between",
	set: "has a value",
	notSet: "is empty",
};

export const ENGLISH_BUILDER: BuilderMessages = {
	byDay: "By day",
	optionFigure: "or type a number",
	figureName: (option) => option,
	entryName: "Name",
	searchOnlyFields: "Search fields",
	places: "Decimals",
	durationUnit: "Unit",
	durationUnits: { day: "Days", hour: "Hours", minute: "Minutes", second: "Seconds" },
	hideEmpty: "Hide empty",
	measureNarrow: "+ Filter",
	measureFiltered: "filtered",
	statistic: "Statistic",
	compareWith: "Compare with",
	compareNone: "None",
	comparePeriods: {
		previous_period: "Previous period",
		previous_year: "Previous year",
	},
	compareCustom: "Custom",
	compareBack: "How many back",
	sortSection: "Sort",
	orderRowsBy: "Sort by",
	sortOwn: "Default",
	sortDirs: { desc: "Highest first", asc: "Lowest first" },
	rowLimit: "Max rows",
	rowLimitAll: "All",
	sortSummary: (order, limit) => {
		const by =
			order === undefined
				? "Default"
				: `${order.label}, ${order.dir === "desc" ? "highest" : "lowest"} first`;
		return limit === undefined ? by : `${by} · top ${String(limit)}`;
	},
	description: "Description",
	descriptionHint: "Add a description",
	customRange: "Custom",
	timeField: "Field",
	shortRange: (r) => `${String(r.last)}${r.unit.charAt(0).toUpperCase()}`,
	fromDay: "From",
	toDay: "To",
	breakdown: "Group dates by",
	timeRange: "Range",
	rolling: "Rolling",
	betweenDates: "Between dates",
	last: "Last",
	withCurrent: (unit) => (unit === "day" ? "Including today" : `Including this ${unit} so far`),
	unit: "Unit",
	units: {
		minute: "minutes",
		hour: "hours",
		day: "days",
		week: "weeks",
		month: "months",
		quarter: "quarters",
		year: "years",
	},
	rangeTo: "to",
	endBeforeStart: "The end is before the start.",
	ops: ENGLISH_OPS,
	filterTest: (op, values) => {
		const word = ENGLISH_OPS[op];
		if (op === "set" || op === "notSet") return word;
		if (op === "between") return `between ${values[0] ?? ""} and ${values[1] ?? ""}`;
		return `${word} ${values.join(", ")}`;
	},
	modes: { all: "all", any: "any", none: "none" },
	matching: "Match",
	addGroup: "+ Group",
	addToGroup: "+ Add to this group",
	removeGroup: "Remove group",
	keptAsWritten: "Can't be edited here",
	keptNested: "Built in",
	value: "Value",
	formula: "Formula",
	formulaUses: (names) => `Uses ${names.join(", ")}`,
	formulaProblem: (p) => {
		if (p.kind === "empty") return "Write a formula, like Hours logged / Tasks.";
		if (p.kind === "unknown")
			return `"${p.text}" is not a measure here, at character ${String(p.at)}.`;
		if (p.kind === "unclosed") return `The bracket at character ${String(p.at)} is never closed.`;
		if (p.kind === "unopened")
			return `A closing bracket has no opening one, at character ${String(p.at)}.`;
		return `Expected a number, a measure or a bracket at character ${String(p.at)}.`;
	},
	addCalculation: "Add calculation",
	optionNames: {
		value: "Main number",
		secondary: "Second number",
		target: "Target",
		changePlaces: "Change decimals",
		full: "Full numbers",
		bars: "Bars",
		heat: "Color by value",
		dots: "Dots vs total",
		parts: "Part of whole",
		trend: "Sparkline",
		change: "Change vs previous",
		compact: "Compact rows",
		title: "Title",
		subtitle: "Subtitle",
		avatar: "Avatar",
		meta: "End value",
		href: "Link",
		against: "Compare to",
		share: "Show as %",
		ownScales: "Separate scales",
		goal: "Treat as goal",
		around: "Reference line",
		namesInside: "Labels inside bars",
		shade: "Color by value",
		striped: "Stripe incomplete periods",
		valueLabels: "Show values when they fit",
		between: "Fill between",
		fromZero: "Start at zero",
		joinGaps: "Join gaps",
		columns: "Columns",
		namesUnder: "Labels below",
		fit: "Trend line",
		corners: "Corner labels",
		panels: "One chart per group",
		image: "Images",
		across: "Vertical line",
		up: "Horizontal line",
		low: "Low",
		high: "High",
		reference: "Reference line",
		intervalLabel: "Range label",
		fromLabel: "Left label",
		toLabel: "Right label",
		keepDateRange: "Lock date range",
		keepFilters: "Lock filters",
		empty: "Empty message",
	},
	// One short line where the name alone is not enough; nothing where it is.
	optionHelp: {
		value: "Automatic uses a calculation if there is one.",
		target: "Shows progress toward this number.",
		full: "12,345 instead of 12K.",
		parts: "Pick two values: one is part of the other.",
		change: "Needs a comparison period.",
		trend: "One row per group, with its trend.",
		href: "Use {entry} for a value, like /tasks/{id}.",
		against: "A goal or average, shown as a tick.",
		goal: "Shows the gap to the goal.",
		around: "A plan or average, shown as a line.",
		between: "Two lines, or one line and the previous period.",
		corners: "Four labels, top left first.",
		image: "A field of image URLs.",
		reference: "The same value on every row, like 0.",
		intervalLabel: 'Like "95% interval".',
		fromLabel: "Defaults to the first field's name.",
		toLabel: "Defaults to the second field's name.",
		keepDateRange: "Ignores the dashboard's date range.",
		keepFilters: "Ignores the filters viewers pick.",
		empty: "Shown when there is no data.",
	},
	optionAutomatic: "Automatic",
	optionNone: "None",
	optionsCleared: (names) =>
		`Cleared ${names.join(", ")}: ${names.length === 1 ? "it no longer fits" : "they no longer fit"} this tile.`,
	kindSays: {
		number: "One figure, large, with how it moved.",
		line: "A value over time.",
		bar: "The values of a field, or periods, side by side.",
		table: "Rows and columns of figures.",
		list: "A row for each value of a field, with its details.",
		area: "A value over time, its parts stacked.",
		multiples: "A small chart over time for each part.",
		heatmap: "Two fields crossed, each cell shaded by its value.",
		funnel: "Steps in order, each with what it keeps of the one before.",
		parts: "What a whole is made of, as one bar of parts.",
		density: "How a value is spread over many records, a curve for each group.",
		scatter: "A dot for each record, placed by two values.",
		slope: "Who moved up the order and who moved down, between then and now.",
		interval: "Each estimate on the span from its low to its high.",
		calendar: "A value by day, a square for each day, stronger for more.",
		chord: "How much moved among a few things, each to each other, as a ring.",
		loom: "How much went from each of these to each of those, in one step.",
	},
	kindNeeds: (kind, need) => ENGLISH_NEEDS[`${kind}.${need}`] ?? ENGLISH_NEED[need],
	moreFields: "More fields",
};

/** A kind's line: the host's, else the English one, so a host gives only the kinds it translates. */
export const kindLine = (messages: Pick<BuilderMessages, "kindSays">, kind: string) =>
	messages.kindSays[kind] ?? ENGLISH_BUILDER.kindSays[kind];
