import { checkInput, cleanGiven, cleanTable, HEADER, keysOf, NOTES } from "../data/clean";
import { addsUp, asShares, levelsOfShares, stackOrder } from "../data/shares";
import type { Env, Header, TimeTable, Value, ValueIn } from "../data/types";
import { stackOf } from "../layout/stack";
import type { Scene } from "../scene/types";
import { paintsOf } from "../theme";
import { bandsIn } from "./area-marks";
import { type ColumnOptions, columnChart } from "./columns";
import { type LineOptions, lineChart } from "./line";
import {
	type Curve,
	inFirstUnit,
	type Naming,
	namingOf,
	reachEnd,
	type TimeNotes,
	timeChart,
} from "./time-chart";

// Values over time as stacked bands: how a whole is made up, and how that changes. Each band
// is named at its right end. Only values that add up are stacked; asked to stack a rate, this
// draws lines instead, since a rate on top of a rate is a height that means nothing.

export type AreaOptions = Header &
	TimeNotes & {
		/**
		 * Stacked (the default), or each band as its share of the whole, the stack filling the
		 * plot: its scale ends at 100%, and a level marked outside 0 to 100% is not drawn.
		 */
		arrange?: "stacked" | "share";
		curve?: Curve;
		naming?: Naming;
	};

/** The options a line chart shares with this one. */
function asLines(options: AreaOptions): LineOptions {
	const { arrange: _arrange, ...rest } = options;
	return rest;
}

/** The options a column chart shares with this one: columns have no curve. */
function asColumns(options: AreaOptions): ColumnOptions {
	const { curve: _curve, ...rest } = options;
	return rest;
}

/** Whether some values lie above zero and some below. */
const crossesZero = (values: readonly Value[]) =>
	values.some((v) => v !== null && v > 0) && values.some((v) => v !== null && v < 0);

/**
 * What an area chart draws of a table. Bands, where its values add up. Lines, where they do
 * not: a rate on a rate is a height that means nothing. Columns, for one period, which has no
 * course to draw, and for a series that changes sign: a band from a gain to a loss would cross
 * the others, and no band's height would be its value. A host that names the picture (a
 * caption, a legend) asks this, so it names what is drawn.
 */
export function areaDraws(given: TimeTable<ValueIn>): "area" | "lines" | "columns" {
	const table = cleanGiven(given);
	if (!addsUp(table.series)) return "lines";
	const columns = table.x.buckets.length < 2 || table.series.some((s) => crossesZero(s.values));
	return columns ? "columns" : "area";
}

/** The keys areaChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<AreaOptions>({ ...HEADER, ...NOTES, arrange: true, curve: true, naming: true });

/** A stacked area chart of series over time. */
export function areaChart(given: TimeTable<ValueIn>, options: AreaOptions, env: Env): Scene {
	const checked = checkInput({ what: "table", data: given }, options, env, { known: KEYS });
	const table = cleanTable(checked);
	const draws = areaDraws(table);
	if (draws === "lines") return lineChart(table, asLines(options), env);
	if (draws === "columns") return columnChart(table, asColumns(options), env);
	const { left, ...inUnit } = inFirstUnit(table);
	const places = table.x.buckets.length;
	// Other is the last band, on top of the stack.
	const ordered = stackOrder(inUnit.table.series);
	const share = options.arrange === "share";
	const series = share ? asShares(ordered, places, env.locale) : ordered;
	const paints = paintsOf(series);
	// Stacked once: the axis reaches the stack's ends, and the bands are drawn along it.
	const stack = stackOf(
		series.map((one) => one.values),
		places,
		"zero",
	);
	return timeChart(
		{
			what: "Stacked area chart",
			left,
			table: { x: table.x, series },
			header: options,
			// Shares are read against shares: a level past the whole has no place on their scale.
			notes: share ? { ...options, references: levelsOfShares(options.references) } : options,
			paints,
			naming: namingOf(options.naming, {
				series: series.length,
				named: series.length,
				atEnds: reachEnd(series),
				header: options,
				env,
			}),
			values: stack.reach,
			zero: "always",
			bands: false,
			stacked: true,
		},
		env,
		(frame) => bandsIn(frame, { series, stack }, { paints, curve: options.curve ?? "straight" }),
	);
}
