import type { TextMeasurer } from "../text/measure";
import type { Words } from "./words";

// What a chart is given. It is close to what a semantic layer's answer already knows: each
// series carries how its values read, whether they may be added up, and its place in the
// palette; time is a list of buckets with their instants, and the one still running says so.

/** A value to draw; null where there is none, which leaves a gap and is never drawn as zero. */
export type Value = number | null;

/**
 * A value as a host gives it: a number, decimal text as a driver sends a numeric ("31900.50"),
 * drawn as its number and written with every digit, or null. Every row and table a chart takes
 * reads its values as this; what it draws is `Value`.
 */
export type ValueIn = number | string | null;

/** How a measure's values read and what they mean. */
export type Measure = {
	label: string;
	/**
	 * A short form for an axis: 12K, $1.2M. `beside`, for values counted in `units`: a value
	 * counted alike whose unit it is written in, so an axis's ticks all read in the unit it steps in.
	 */
	tick: (value: number, beside?: number) => string;
	/**
	 * For values counted in several units (a duration: a day, an hour, a minute, a second), the
	 * size of each, largest first, counted as the values are. An axis steps in whole numbers of
	 * one of them and writes every tick in it: 2, 4, 6 days, never 2.31 days.
	 */
	units?: readonly number[];
	/** The full form, for a label or a tooltip. */
	text: (value: number) => string;
	/**
	 * The full form of a value given as decimal text (a driver's numeric), every digit kept.
	 * Left out, such a value is written as its number.
	 */
	exact?: (digits: string) => string;
	/** Counts: the axis steps in whole numbers. */
	whole?: boolean;
	/** False for a rate or an average: its values are never stacked or summed. */
	additive?: boolean;
	/**
	 * Its values are shares of a whole, written as percents. A change in one is said in points
	 * or as its two values, never as a percent of a percent (4% to 3% is not "down 25%").
	 */
	share?: boolean;
	/** Writes an unsigned difference in percentage points in this measure's units. */
	points?: (size: number) => string;
	/** Which way is good, so a change can be read as better or worse. */
	better?: "up" | "down";
	/**
	 * What its values are counted in, when it is not a plain number: a currency's code, or "%".
	 * A chart over time reads every series on its first series' axis, so a series in another
	 * unit is not drawn there and is named under the chart (`Scene.left`).
	 */
	unit?: string;
};

/**
 * How a measure's numbers read, for whatever writes them along an axis: the short form, the
 * full form, and whether they step in whole numbers.
 */
export type Reads = Pick<Measure, "tick" | "text" | "whole" | "units">;

/**
 * The colour a thing asks for, in every kind that colours things one by one (a series, a
 * ranked bar, a scatter's point): its place in the palette, which follows the thing so a
 * filter repaints no survivor; or a colour of its own, which wins over the palette's.
 */
export type Tint = {
	slot?: number;
	color?: string;
};

/** A thing that may be Other: everything a limit folded together, drawn last, in the quiet grey unless it brings a colour of its own. */
export type Toned = Tint & {
	/**
	 * Whether it is Other. `true` makes it Other, and `false` keeps it a thing of its own,
	 * whatever its name. Left out, a part of a whole (a parts chart's, a treemap's, a stack's) is
	 * Other when its name is the host's own word for Other (`words.other`: "Sonstige" for a host
	 * that draws in German, "Other" by default), as a query with a limit names its rest.
	 */
	other?: boolean;
};

/** A series of a time chart: its values as given (`ValueIn`, decimal text too) or as drawn (`Value`). */
export type Series<V extends ValueIn = Value> = Toned & {
	key: string;
	label: string;
	/** One value per place on the x axis. */
	values: readonly V[];
	/**
	 * Each value as the host writes it, place for place, when it has a more exact way than the
	 * measure's (a decimal a float cannot hold). The picture is still placed by `values`.
	 */
	texts?: readonly (string | undefined)[];
	measure: Measure;
	/** The same series over the comparison period, place for place. */
	previous?: readonly V[];
	/**
	 * The series over the whole range, as the host writes it: what a small chart's head says in
	 * place of the last value. It is the host's to know, since values of time buckets may not add
	 * up to it (the people active in a week are not each day's, added).
	 */
	whole?: string;
};

export type Grain = "minute" | "hour" | "day" | "week" | "month" | "quarter" | "year";

/**
 * A time bucket: its name (a local date, or an hour's instant), its first instant and the first
 * instant after it, in milliseconds, and whether the data covers only part of it.
 */
export type Bucket = {
	label: string;
	from: number;
	to: number;
	partial?: "start" | "end" | "both";
};

export type TimeX = {
	grain: Grain;
	buckets: readonly Bucket[];
	/**
	 * Each bucket's whole name as the host writes it, bucket for bucket, for a tooltip and the
	 * summary. Left out, a bucket is named from the calendar ("Nov 2 – 8, 2026" for a week).
	 */
	titles?: readonly (string | undefined)[];
	/** The zone hour buckets are named in; day and longer buckets name local dates already. */
	zone?: string;
};

/**
 * Series over time. A chart reads every series of a table on one value axis, whose numbers its
 * first series' measure writes: series may be measures of different names (tasks and hours),
 * but they are read in one unit. Measures in different units belong in different charts, or in
 * small multiples with a scale each.
 */
export type TimeTable<V extends ValueIn = Value> = { x: TimeX; series: readonly Series<V>[] };

/** Where a chart is drawn: its size, how wide a text is, the reader's locale and words. */
export type Env = {
	width: number;
	height: number;
	measure: TextMeasurer;
	locale?: string;
	/** The decimals of a share the chart works out; without it a percent is written as any is. */
	percentPlaces?: number;
	words?: Words;
	/**
	 * Only the height the picture asks for is wanted (`Scene.natural`), to size a box that cannot
	 * be measured yet. A chart of rows lying down then lays no row out: it answers with its
	 * header alone and that height, and says nothing of its rows. It is the height the chart asks
	 * for laid out wherever it has room across for its rows; whether a width has that room is
	 * known only by laying it out, so a chart too narrow to draw a row is still asked for its
	 * rows' height here. A grid's answer turns on the width asked at, since its width sets how
	 * many rows its cells allow, and so does small multiples', since their width sets how many
	 * panels stand across. A chart that fills any height asks for none, and is laid out as ever.
	 */
	sizing?: boolean;
};

/**
 * Why a thing given is not drawn, in every kind that names it: it has no value, it is below zero
 * or zero (no size in a whole), it is too small to draw even beside the others, it is a flow's
 * node no link has, or it is a part a stack of a measure that does not add up has no colour for
 * past the palette's six (a sum of rates is no Other to fold it into), "Not shown".
 */
export type Unseen = "none" | "below" | "zero" | "small" | "paths" | "past";

/** Why a value given has no mark of its own: it has no value, it is below zero, or it is zero. */
export type NoMark = Extract<Unseen, "none" | "below" | "zero">;

/** Why a value has no mark (`NoMark`); nothing for one above zero. */
export function whyNoMark(value: Value): NoMark | undefined {
	if (value === null) return "none";
	if (value < 0) return "below";
	return value === 0 ? "zero" : undefined;
}

/** What a chart says of itself, drawn inside it so a saved picture stands alone. */
export type Header = { title?: string; subtitle?: string; source?: string };

/** A value marked across the plot: a goal, an average, a limit. */
export type Reference = { value: number; label: string };

/** A moment marked on a time axis: a launch, a price change. */
/** A moment marked on a time axis; with `to`, the span from `at` to `to` is shaded too. */
export type EventMark = { at: number; label: string; to?: number };
