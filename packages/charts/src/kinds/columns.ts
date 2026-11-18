import { cleanTable } from "../data/clean";
import { addsUp, asShares, levelsOfShares, stackOrder } from "../data/shares";
import type { Env, Header, Series, TimeTable } from "../data/types";
import { stackHeights } from "../layout/stack";
import type { Scene } from "../scene/types";
import { paintsOf } from "../theme";
import { columnAt, groupedBars, stackedBars } from "./columns-marks";
import { type Naming, namingOf, reachEnd, type TimeNotes, timeChart } from "./time-chart";

// Values over time as columns: one per bucket, all one width. Several series stack when their
// values add up, with Other on top, and stand side by side when they do not (a rate is never
// stacked). The period still running is drawn faint, and a loss hangs below zero.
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

/** Every height the axis must reach: the stacks' ends, or each bar's own value. */
function heightsOf(shape: Arranged, places: number): number[] {
	const values = shape.series.map((s) => s.values);
	return shape.stack ? stackHeights(values, places) : values.flat().filter((v) => v !== null);
}

/** A column chart of series over time. */
export function columnChart(given: TimeTable, options: ColumnOptions, env: Env): Scene {
	const table = cleanTable(given);
	const shape = arranged(table, options, env);
	const paints = paintsOf(shape.series);
	const count = shape.series.length;
	return timeChart(
		{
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
			values: heightsOf(shape, table.x.buckets.length),
			zero: "always",
			bands: true,
		},
		env,
		(frame) => {
			const at = columnAt(frame, paints);
			return shape.stack ? stackedBars(shape.series, at) : groupedBars(shape.series, at);
		},
	);
}
