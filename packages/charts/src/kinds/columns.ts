import { checkInput, cleanTable, HEADER, keysOf, NOTES } from "../data/clean";
import { ChartInputError } from "../data/input-error";
import { addsUp, asShares, levelsOfShares, stackOrder } from "../data/shares";
import type { Env, Header, Series, TimeTable, ValueIn } from "../data/types";
import { columnWidth } from "../marks/budget";
import type { Scene } from "../scene/types";
import { paintsOf } from "../theme";
import {
	type DrawnColumns,
	drawnIn,
	FILL,
	heightsOf,
	type Merge,
	type Shade,
	shadeIn,
} from "./columns-data";
import { columnLabels, labelRoom } from "./columns-labels";
import { columnsFor, KEY_ROOM, keyFits } from "./columns-layout";
import { columnAt, groupedBars, keyNodes, mergedTargets, stackedBars } from "./columns-marks";
import { mergedWords, shadeWords } from "./columns-words";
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
// One series may be shaded by its value (`shade`): each column of a whole period as strong as its
// value is far from zero, on the series' one hue, so the eye lands on the strong stretches. The
// key of that shade stands under the header: zero, a ramp, the value furthest from zero. It gives
// way before the plot does, and good and bad colours have no part in it: strength is amount.

export type ColumnOptions = Header &
	TimeNotes & {
		/**
		 * Stacked (the default for values that add up), side by side, or as shares of the whole:
		 * its scale ends at 100%, and a level marked outside 0 to 100% is not drawn.
		 */
		arrange?: "stacked" | "grouped" | "share";
		naming?: Naming;
		/** One series only: each column as strong as its value is far from zero. */
		shade?: boolean;
		/** How to mark incomplete buckets. Defaults to the original faint outline. */
		partial?: "faint" | "striped";
		/** Optional replacement colour or theme token for incomplete buckets of one series. */
		partialColor?: string;
		/** Print values when a single series leaves room. Omitted by default. */
		valueLabels?: "auto" | "none";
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
const KEYS = keysOf<ColumnOptions>({
	...HEADER,
	...NOTES,
	arrange: true,
	naming: true,
	shade: true,
	partial: true,
	partialColor: true,
	valueLabels: true,
});

/**
 * Whether the columns are shaded by their value. Two series or more are refused: their colours
 * say which series a column is, and one colour cannot also say how much.
 */
function shadedOf(given: TimeTable<ValueIn>, options: ColumnOptions): boolean {
	const count = given.series.length;
	if (options.partialColor !== undefined && count > 1)
		throw new ChartInputError(
			"partialColor",
			"A single colour would hide which series each incomplete bar belongs to. Use partial: 'striped' alone.",
		);
	if (options.shade === true && count > 1)
		throw new ChartInputError(
			"shade",
			`Expected one series to shade by its value: the table has ${String(count)}, and their colours say which series a column is. Leave shade out, or draw one series.`,
		);
	return options.shade === true;
}

/** How the columns drawn are shaded, and the two ends its key names where it has a key: where they read apart, and fit across. */
type Shading = { shade: Shade; words: readonly [string, string] | undefined };

/** The shading of one series' columns as drawn; nothing when no column of a whole period has a value. */
function shadingOf(drawn: DrawnColumns, merge: Merge, env: Env): Shading | undefined {
	const shade = shadeIn(drawn, merge);
	const reads = drawn.series[0]?.measure;
	if (shade === undefined || reads === undefined) return undefined;
	const words = shadeWords(shade, reads);
	return { shade, words: words !== undefined && keyFits(words, env) ? words : undefined };
}

/** A column chart of series over time. */
export function columnChart(given: TimeTable<ValueIn>, options: ColumnOptions, env: Env): Scene {
	const checked = checkInput({ what: "table", data: given }, options, env, { known: KEYS });
	const shaded = shadedOf(given, options);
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
	const labels = labelRoom(shape.series, options, env);
	const drawnOf = (merge: Merge) => {
		const known = made.get(merge) ?? drawnIn(shape.series, merge, shape.stack);
		made.set(merge, known);
		return known;
	};
	const partial = options.partialColor;
	const shadingIn = (merge: Merge) => (shaded ? shadingOf(drawnOf(merge), merge, env) : undefined);
	/**
	 * The plan with its buckets drawn in some columns: the axis reaches the columns' heights.
	 * `keyed`, it keeps a line over the plot for the key of its shade, when it has one.
	 */
	const planOf = (merge: Merge, gutter: number, keyed: boolean, reserved: number): TimePlan => ({
		...base,
		...mergedWords(merge, table.x, env),
		...(partial === undefined
			? {}
			: {
					itemAt: (_series: Series, i: number) => {
						const slot = merge.slotOf[i];
						return slot !== undefined && merge.slots[slot]?.partial === true
							? { color: partial }
							: undefined;
					},
				}),
		values: heightsOf(drawnOf(merge)),
		gutter,
		above: keyed && shadingIn(merge)?.words !== undefined ? KEY_ROOM : reserved,
	});
	const settled = (keyed: boolean, reserved: number) => ({
		keyed,
		reserved,
		...columnsFor(table.x, neededOf(shape), (tried, left) =>
			framedOf(planOf(tried, left, keyed, reserved), env),
		),
	});
	// Optional decoration must never cost a bar. Try the measured labels once.
	// If the frame, bands or merged columns ruled them out, return the whole row.
	const first = settled(shaded, labels);
	const names =
		labels !== 0 && first.room !== undefined
			? columnLabels(
					columnAt(first.room.frame, paints, { given: shape.series, merge: first.merge }),
					labels,
					env,
				)
			: [];
	const retry = (first.room === undefined && shaded) || (labels !== 0 && names.length === 0);
	const { merge, gutter, room, keyed, reserved } = retry ? settled(false, 0) : first;
	const paint = (frame: TimePlot) => {
		const shading = shadingIn(merge);
		const at = {
			...columnAt(frame, paints, { given: shape.series, merge, shade: shading?.shade }),
			partial: options.partial,
			partialColor: options.partialColor,
		};
		const drawn = drawnOf(merge);
		const bars = mergedTargets(
			drawn.stack === undefined
				? groupedBars(drawn.series, at)
				: stackedBars({ series: drawn.series, stack: drawn.stack }, at),
			merge,
		);
		const key = keyed && shading?.words !== undefined ? keyNodes(shading.words, at, env) : [];
		return { ...bars, nodes: [...key, ...bars.nodes, ...names] };
	};
	return framedChart(planOf(merge, gutter, keyed, reserved), env, { room, paint });
}
