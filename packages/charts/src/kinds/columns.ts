import { cleanTable } from "../data/clean";
import { addsUp, asShares, levelsOfShares, stackOrder } from "../data/shares";
import type { Env, Header, Series, TimeTable } from "../data/types";
import type { Scene } from "../scene/types";
import { paintsOf } from "../theme";
import { heightsOf, type Merge, mergedSeries } from "./columns-data";
import { columnsFor } from "./columns-layout";
import { columnAt, groupedBars, mergedTargets, stackedBars } from "./columns-marks";
import { mergedWords } from "./columns-words";
import {
	framedChart,
	framedOf,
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

/** What a bucket's own column must be wide to be drawn: a pixel, or side by side a pixel a series. */
const neededOf = (shape: Arranged) => (shape.stack ? 1 : Math.max(1, shape.series.length));

/** A column chart of series over time. */
export function columnChart(given: TimeTable, options: ColumnOptions, env: Env): Scene {
	const table = cleanTable(given);
	const shape = arranged(table, options, env);
	const paints = paintsOf(shape.series);
	const count = shape.series.length;
	const base: Omit<TimePlan, "values"> = {
		what: "Column chart",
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
	};
	/** The plan with its buckets drawn in some columns: the axis reaches the columns' heights. */
	const planOf = (merge: Merge, gutter: number): TimePlan => ({
		...base,
		...mergedWords(merge, table.x, env),
		values: heightsOf(
			mergedSeries(shape.series, merge, shape.stack),
			shape.stack,
			merge.slots.length,
		),
		gutter,
	});
	const { merge, gutter, room } = columnsFor(table.x, neededOf(shape), (tried, left) =>
		framedOf(planOf(tried, left), env),
	);
	const paint = (frame: TimePlot) => {
		const at = columnAt(frame, paints, { given: shape.series, merge });
		const drawn = mergedSeries(shape.series, merge, shape.stack);
		return mergedTargets(shape.stack ? stackedBars(drawn, at) : groupedBars(drawn, at), merge);
	};
	return framedChart(planOf(merge, gutter), env, { room, paint });
}
