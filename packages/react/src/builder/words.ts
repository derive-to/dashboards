// The widget builder's words beyond the basics in messages.ts: custom ranges and typed filters.
import type { DisplayOptionName, Grain, Op } from "@derive-to/dashboards-core";
import type { GroupMode } from "./filter-tree";
import type { FormulaProblem } from "./formula-parse";
import type { Need } from "./kind-needs";

/** The units a rolling range counts in. */
export type RangeUnit = Exclude<Grain, "hour">;

export type BuilderMessages = {
	/** The offer that draws a widget's dates by day, for a kind that reads no other grain. */
	byDay: string;
	/** Beside an option that names an entry: a figure typed in its place, such as a goal. */
	optionFigure: string;
	/** The name of the calc a typed figure becomes, by the option it is for. */
	figureName: (option: string) => string;
	/** The label of an entry's own name, typed in place. */
	entryName: string;
	/** Over a measure's own filter: the rows that measure alone counts. */
	measureCounts: string;
	/** The link that adds a condition to a measure's own filter. */
	measureNarrow: string;
	/** What a measure with no filter of its own counts. */
	measureCountsAll: string;
	/** Beside a measure that has a filter of its own. */
	measureFiltered: string;
	/** The label of the period a query is compared with. */
	compareWith: string;
	/** No comparison, in the menu of periods to compare with. */
	compareNone: string;
	/** Each period a query can be compared with, in that menu. */
	comparePeriods: Record<"previous_period" | "previous_year", string>;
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
	bothDaysIncluded: string;
	endBeforeStart: string;
	/** Each operator as the filter editor offers it: "more than", "doesn't contain". */
	ops: Record<Op, string>;
	/** A condition's test in words: "is done, review", "between 2 and 8", "is empty". */
	filterTest: (op: Op, values: readonly string[]) => string;
	/** How a group or the whole filter matches: all, any or none of its parts. */
	modes: Record<GroupMode, string>;
	/** "Rows matching" … "all" … "of these:". */
	matching: string;
	ofThese: string;
	addGroup: string;
	addToGroup: string;
	removeGroup: string;
	/** A part set in code the builder cannot edit, kept as it is on Save. */
	keptAsWritten: string;
	keptNested: string;
	value: string;
	/** Under between: "Both ends included." */
	bothEnds: string;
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
	/** Options, for a kind with no option of its own beyond the two every kind has. */
	nothingToSet: string;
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
	"slope.split": "A slope chart ranks the values of a field, then and now.",
	"slope.whole":
		"A slope chart has no time axis: compare the whole period with the one before, or pick two values.",
	"interval.split": "An interval chart has a row for each value of a field.",
	"interval.whole":
		"An interval chart has no time axis: it reads each estimate over the whole period.",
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
	optionFigure: "or type a figure",
	figureName: (option) => option,
	entryName: "Name",
	measureCounts: "Counts only the rows where",
	measureNarrow: "Add condition",
	measureCountsAll: "Every row the widget reads.",
	measureFiltered: "some rows only",
	compareWith: "Compare with",
	compareNone: "Nothing",
	comparePeriods: {
		previous_period: "The period before",
		previous_year: "The same period a year before",
	},
	sortSection: "Sort and rows",
	orderRowsBy: "Order rows by",
	sortOwn: "The tile's own order",
	sortDirs: { desc: "Highest first", asc: "Lowest first" },
	rowLimit: "Keep the first",
	rowLimitAll: "all",
	sortSummary: (order, limit) => {
		const by =
			order === undefined
				? "The tile's own order"
				: `${order.label}, ${order.dir === "desc" ? "highest" : "lowest"} first`;
		return limit === undefined ? by : `${by} · first ${String(limit)} rows`;
	},
	description: "Description",
	descriptionHint: "What this shows, in a line",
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
	units: { day: "days", week: "weeks", month: "months", quarter: "quarters", year: "years" },
	rangeTo: "to",
	bothDaysIncluded: "Both days included, in the dashboard's time zone.",
	endBeforeStart: "The end is before the start.",
	ops: ENGLISH_OPS,
	filterTest: (op, values) => {
		const word = ENGLISH_OPS[op];
		if (op === "set" || op === "notSet") return word;
		if (op === "between") return `between ${values[0] ?? ""} and ${values[1] ?? ""}`;
		return `${word} ${values.join(", ")}`;
	},
	modes: { all: "all", any: "any", none: "none" },
	matching: "Rows matching",
	ofThese: "of these:",
	addGroup: "+ Group",
	addToGroup: "+ Add to this group",
	removeGroup: "Remove group",
	keptAsWritten: "set in code, kept as is",
	keptNested: "Conditions set in code, kept as written",
	value: "Value",
	bothEnds: "Both ends included.",
	formula: "Formula",
	formulaUses: (names) => `Uses ${names.join(", ")}. A division by zero shows as empty.`,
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
		value: "Main figure",
		secondary: "Second figure",
		target: "Target",
		full: "Write amounts in full",
		bars: "Bars",
		heat: "Shade by value",
		dots: "Dot against the total",
		parts: "Part inside its whole",
		trend: "Small chart over time",
		change: "Change from the period before",
		compact: "Closer rows",
		title: "Row title",
		subtitle: "Under the title",
		avatar: "Avatar",
		meta: "Number at the end",
		href: "Link",
		against: "Read against",
		share: "Show as shares",
		ownScales: "A scale for each chart",
		goal: "Read as a goal",
		around: "Read around",
		namesInside: "Names inside the bars",
		shade: "Shade columns by value",
		between: "Fill between",
		columns: "Columns",
		namesUnder: "Names under the bar",
		fit: "Fit",
		corners: "Corner names",
		panels: "A plot for each group",
		image: "Pictures",
		across: "Level across",
		up: "Level up",
		low: "Low end",
		high: "High end",
		reference: "Line to judge by",
		intervalLabel: "What the span is",
		fromLabel: "Word over the left",
		toLabel: "Word over the right",
		keepDateRange: "Keep its own dates",
		empty: "When there is no data",
	},
	// Written for the person at the builder. Core's own lines (`DISPLAY_HELP`) are for an agent
	// reading a tool's definition, and speak of query entries.
	optionHelp: {
		value:
			"The figure shown large. Automatic picks a calculation when there is one, else the first value.",
		secondary: "A second, smaller figure under the number, beside its name.",
		target:
			"A goal the number fills toward, such as a calculation of 500: a ring beside the number shows how much is reached, and a line under it says the share. Its name labels it. A value that is better lower reads it as a limit.",
		full: "Write every amount in full. Without it, amounts of a thousand or more are rounded to whole units.",
		bars: "Draw a bar beside each value, its length measured against the column's largest value.",
		heat: "Shade each cell by its value, darker for more.",
		dots: "Draw each value as a dot on a scale, with a tick where the total stands. For a rate or an average.",
		parts: "Pick two values, one a part of the other: the part is drawn inside the whole's bar.",
		change:
			"Write how each value moved against the period before, after the value. The tile needs a period to compare with.",
		trend:
			"Draw how each row went over time, small, beside its value. The table then has one row for each group over the whole period.",
		compact: "Draw the rows closer together.",
		title: "What each row is titled by.",
		subtitle: "What is written under the title.",
		avatar: "Whose initials make the row's avatar.",
		meta: "What ends each row: a number, or how long ago.",
		href: "A link for each row. {entry} becomes that entry's value, as in /tasks/{id}.",
		against: "A value each bar is read against (a goal, an average), drawn as a tick on the bar.",
		share: "Draw each band as its share of the whole.",
		ownScales:
			"Give each small chart its own scale. Without it they share one, so their heights compare.",
		goal: "Read the value each bar is read against as its goal: a band runs to it and the gap is written.",
		around:
			"A level the bars or the line are read around, such as a plan or the overall average. Its name labels the line.",
		namesInside: "Write each name inside its bar, the rows closer together.",
		shade: "Shade each column by how far it is from zero. For one series over time.",
		between:
			"Fill between two lines, or between one line and the period before. The tile needs a period to compare with for one.",
		columns: "Draw each small chart as columns instead of a line.",
		namesUnder:
			"Name the parts under the bar instead of over it, for a bar right below a headline.",
		fit: 'Draw a line through the points: "line" for a straight line, "smooth" for a curve that follows them.',
		corners: "Names for the four corners, top left first, in reading order.",
		panels: "Draw each group in a small plot of its own, all on the same two axes.",
		image: "A field whose values are the addresses of pictures, drawn as the points' marks.",
		across:
			"A level on the first value, such as a target or the overall average, drawn as a line up the plot.",
		up: "A level on the second value, drawn as a line across the plot. With a level across, it parts the plot in four.",
		low: "The value that is the low end of each row's interval.",
		high: "The value that is the high end of each row's interval.",
		reference:
			"A value that is the same on every row, such as no change at zero, drawn as a line. A row is coloured only when its whole interval is clear of it.",
		intervalLabel: 'What the span is, such as "95% interval", said under the chart.',
		fromLabel:
			'The word over the side things came from, such as "Last year". Left empty, the first field\'s name.',
		toLabel:
			'The word over the side things went to, such as "This year". Left empty, the second field\'s name.',
		keepDateRange: "Keep this tile's own dates, whatever period the dashboard or a viewer picks.",
		empty: "What the tile says when there is nothing to show.",
	},
	optionAutomatic: "Automatic",
	optionNone: "None",
	nothingToSet: "Nothing to set for this kind",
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
