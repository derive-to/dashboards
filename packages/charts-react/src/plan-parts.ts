import type { Env, Grain, HoverItem, HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { ChartKind, Drawn, Series, TileRendererProps } from "@derive-to/dashboards-react";
import type { RowAt } from "./answer-check";
import { namedFew } from "./words";

// What every chart tile's plan is made of: the kinds, the plan itself, and the small parts the
// plans of each shape share.

/** The kinds of chart a tile draws. */
export type Kind = ChartKind;

/** What a tile draws: the chart for a size, the way back to its rows, and what it leaves out. */
export type Plan = {
	drawn: Drawn;
	/** The kind of chart drawn, which the table's caption names: a line tile by category draws bars. */
	drew: Kind;
	/**
	 * Draws the chart in a room. `how.held` says one of its values is held (the one a reader
	 * opened), so a chart with a mark of its own choosing (a grid's best cell) leaves that out:
	 * the held value is then the only one marked.
	 */
	draw: (env: Env, how?: { held?: boolean }) => Scene;
	/**
	 * Whether the chart is rows lying down (ranked bars, a funnel, a grid), which says how tall
	 * its rows ask it to be: a tile sized by what it holds lets such a chart fit.
	 */
	lying?: true;
	/**
	 * Whether the chart is small multiples, whose panels say how tall it is: a panel for every
	 * series at its best shape. A tile sized by what it holds lets it fit as it lets rows lying
	 * down.
	 */
	panels?: true;
	/**
	 * Whether the chart says how tall it is (`Scene.natural`) in an arrangement of its own, neither
	 * rows lying down nor panels: a parts bar with its names, a ring in its square, a calendar's
	 * weeks. A tile sized by what it holds lets it fit as it lets rows lying down.
	 */
	natural?: true;
	/**
	 * The point behind a hover stop, by the stop's key: a bucket's label, a bar's row key, a grid's
	 * cell. A plan whose marks open rows by `rowAt` has no point for them, and says none.
	 */
	pointOf: (stop: HoverStop) => number | undefined;
	/**
	 * The series behind an item of a stop, whose row a click opens: over time the series the
	 * item's key names, for bars the one series drawn, for a grid's cell or a funnel's step the
	 * one the stop itself is of. Left out when no item stands for one row (bars that sum a split).
	 */
	seriesOf?: (item: HoverItem, stop: HoverStop) => Series | undefined;
	/**
	 * The answer's row a mark opens, for a chart whose marks are not points of a series (a part, a
	 * ribbon, a dot of a scatter): a reader's own (`answerRows`, `answerFlow`, `answerSwarm`).
	 * Undefined for a mark no one row stands behind, which opens nothing and is not offered.
	 * When given, a click is found by it alone, never by `pointOf` and `seriesOf`.
	 */
	rowAt?: RowAt;
	/**
	 * The value a mark found by `rowAt` stands for, by its column's id (`m1`), which the drill is
	 * told; the first series' column when left out.
	 */
	entry?: string;
	/**
	 * What the chart does not draw, named under it: the values left to the table, and the points
	 * with no place on its axis (a row with no time bucket, by the dashboards' word for it).
	 */
	notDrawn: readonly string[];
	/**
	 * What each bar adds up, when a bar is the sum of a split's parts: drawn, inside the bar, and
	 * so never among `notDrawn`. Left out when no mark sums several series.
	 */
	summed?: readonly string[];
	/** How many points the chart is given: its buckets, its bars, its cells or its steps. */
	points: number;
	/** Whether no value of what the chart draws is there: a tile then says so, and draws no chart. */
	empty: boolean;
	/** Explains returned observations that were all rejected by this renderer. */
	emptyReason?: string;
};

/**
 * The note's labels: the series left out, then the values the answer itself does not draw, then
 * whatever else has no place (`more`). The first few are named and the rest counted, the count
 * always last, so it counts everything it stands for.
 */
export function leftOut(
	labels: readonly string[],
	at: { drawn: Drawn; props: TileRendererProps; more?: readonly string[] },
): string[] {
	const all = [...labels, ...at.drawn.notDrawn.map((c) => c.label), ...(at.more ?? [])];
	return namedFew(all, at.props.messages);
}

/** The one series a plan draws, as every item's series, when it draws one. */
export const oneOf = (series: readonly Series[]) => {
	const [only] = series;
	return only === undefined || series.length !== 1 ? {} : { seriesOf: () => only };
};

/** The point behind a stop's key, in a map from keys to points. */
export const byKey = (points: ReadonlyMap<string, number>) => (stop: HoverStop) =>
	points.get(stop.key);

/**
 * Whether there is no value to draw: none at all, or one that is not a number a chart draws
 * (not a number, or not finite). A tile with none to draw says so, as one with none at all does.
 */
export const noValue = (value: number | null | undefined) =>
	value === null || value === undefined || !Number.isFinite(value);

/**
 * Whether a series over time has nothing in it to draw: no value at all, or, for a measure
 * that adds up (a count, a sum), nothing but zeros. A query that fills the periods it has no
 * rows for answers an account with no data with a zero for every period, and a line along
 * zero on an axis from 0 to 1 says less than the words every other tile says then. A rate of
 * zero is not nothing: its periods had rows, and none of them counted. Nor is a quiet hour read
 * by the minute: that nothing happened is what it is watched for.
 */
export const nothingOverTime = (
	series: { values: readonly (number | null)[]; measure: { additive?: boolean } },
	grain: Grain,
) => {
	const zeros = grain === "minute" || grain === "hour" || series.measure.additive === false;
	return series.values.every((value) => noValue(value) || (value === 0 && !zeros));
};

/**
 * The row an item of a stop opens, with the series it is a value of: that series' row at the
 * stop's point; none for an item no one row stands behind. A plan that finds rows by `rowAt`
 * has no series for them: `openOf` reads both.
 */
export function rowOf(plan: Plan, stop: HoverStop, item: HoverItem) {
	const point = plan.pointOf(stop);
	const series = plan.seriesOf?.(item, stop);
	const row =
		point === undefined || series === undefined ? undefined : plan.drawn.rowAt(point, series.key);
	return row === undefined || series === undefined ? undefined : { row, series };
}

/**
 * The row an item of a stop opens and the value it is of (`entry`, a column's id), as the drill
 * is told them: by the plan's `rowAt` where it has one, else by its point and series (`rowOf`).
 * None for an item no one row stands behind.
 */
export function openOf(
	plan: Plan,
	stop: HoverStop,
	item: HoverItem,
): { row: number; entry: string | undefined } | undefined {
	if (plan.rowAt !== undefined) {
		const row = plan.rowAt(stop, item);
		const entry = plan.entry ?? plan.drawn.series[0]?.column.id;
		return row === undefined ? undefined : { row, entry };
	}
	const at = rowOf(plan, stop, item);
	return at === undefined ? undefined : { row: at.row, entry: at.series.column.id };
}
