import { checkInput, cleanTable, HEADER, keysOf, NOTES } from "../data/clean";
import { addsUp, asShares, levelsOfShares, stackOrder } from "../data/shares";
import type { Env, Header, Series, TimeTable, ValueIn } from "../data/types";
import { columnWidth } from "../marks/budget";
import type { Scene } from "../scene/types";
import { paintsOf } from "../theme";
import { type DrawnColumns, drawnIn, FILL, heightsOf, type Merge } from "./columns-data";
import { columnsFor } from "./columns-layout";
import { columnAt, groupedBars, mergedTargets, stackedBars } from "./columns-marks";
import { mergedWords } from "./columns-words";
import {
	framedChart,
	framedOf,
	inFirstUnit,
	type Naming,
	namingOf,
	reachEnd,
	type TimeNotes,
	type TimePlan,
	type TimePlot,
} from "./time-chart";

// Values over time as columns: one per bucket, all one width. Several series stack when their
// values add up, with Other on top, and stand side by side when they do not (a rate is never
// stacked). The period still running is drawn faint, and a loss hangs below zero. With more
// buckets than the plot has pixels, neighbouring buckets share a column as tall as their
// average (`columns-data.ts`), and the chart says so in its summary and beside each bucket.
// A column chart has no `focus`: its series are the parts of one stack, or stand side by side
// to be compared, and greying some of them would hide parts of the whole it shows.

export type ColumnOptions = Header &
	TimeNotes & {
		/**
		 * Stacked (the default for values that add up), side by side, or as shares of the whole:
		 * its scale ends at 100%, and a level marked outside 0 to 100% is not drawn.
		 */
		arrange?: "stacked" | "grouped" | "share";
		naming?: Naming;
	};

type Arranged = { series: Series[]; stack: boolean; share?: boolean };

/** The series to draw and how: shares are stacked; values that do not add up stand side by side. */
function arranged(table: TimeTable, options: ColumnOptions, env: Env): Arranged {
	const wanted = options.arrange ?? "stacked";
	// Other is drawn last: on top of a stack, and the last of the columns side by side.
	const series = stackOrder(table.series);
	if (wanted === "grouped" || !addsUp(series)) return { series, stack: false };
	if (wanted === "stacked") return { series, stack: true };
	return { series: asShares(series, table.x.buckets.length, env.locale), stack: true, share: true };
}

/**
 * What a bucket's own column must be wide to be drawn: a pixel, or side by side a pixel a
 * series; and wide enough for its segments to keep to the mark budget.
 */
const neededOf = (shape: Arranged) =>
	Math.max(shape.stack ? 1 : shape.series.length, columnWidth(shape.series.length, FILL));

/** The keys columnChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<ColumnOptions>({ ...HEADER, ...NOTES, arrange: true, naming: true });

/** A column chart of series over time. */
export function columnChart(given: TimeTable<ValueIn>, options: ColumnOptions, env: Env): Scene {
	const checked = checkInput({ what: "table", data: given }, options, env, { known: KEYS });
	const { table, left: otherUnit } = inFirstUnit(cleanTable(checked));
	const shape = arranged(table, options, env);
	const paints = paintsOf(shape.series);
	const count = shape.series.length;
	const base: Omit<TimePlan, "values"> = {
		what: "Column chart",
		left: otherUnit,
		table: { x: table.x, series: shape.series },
		header: options,
		// Shares are read against shares: a level past the whole has no place on their scale.
		notes:
			shape.share === true
				? { ...options, references: levelsOfShares(options.references) }
				: options,
		paints,
		// Beside the last column, a series with no value there would have no name at all.
		naming: namingOf(options.naming, {
			series: count,
			named: count,
			atEnds: shape.stack && count > 1 && reachEnd(shape.series),
			header: options,
			env,
		}),
		zero: "always",
		bands: true,
		stacked: shape.stack,
	};
	// Each way of drawing the buckets in columns is averaged and stacked once: the axis that
	// frames it and the marks drawn in that frame read the same columns.
	const made = new Map<Merge, DrawnColumns>();
	const drawnOf = (merge: Merge) => {
		const known = made.get(merge) ?? drawnIn(shape.series, merge, shape.stack);
		made.set(merge, known);
		return known;
	};
	/** The plan with its buckets drawn in some columns: the axis reaches the columns' heights. */
	const planOf = (merge: Merge, gutter: number): TimePlan => ({
		...base,
		...mergedWords(merge, table.x, env),
		values: heightsOf(drawnOf(merge)),
		gutter,
	});
	const { merge, gutter, room } = columnsFor(table.x, neededOf(shape), (tried, left) =>
		framedOf(planOf(tried, left), env),
	);
	const paint = (frame: TimePlot) => {
		const at = columnAt(frame, paints, { given: shape.series, merge });
		const drawn = drawnOf(merge);
		return mergedTargets(
			drawn.stack === undefined
				? groupedBars(drawn.series, at)
				: stackedBars({ series: drawn.series, stack: drawn.stack }, at),
			merge,
		);
	};
	return framedChart(planOf(merge, gutter), env, { room, paint });
}
