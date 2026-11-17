import { cleanTable } from "../data/clean";
import type { Env, Header, Series, TimeTable } from "../data/types";
import type { Curve } from "../marks/lines";
import { pointsOf, seriesLine } from "../marks/series-line";
import type { Paint, Scene, SceneNode } from "../scene/types";
import { MUTED, paintsOf } from "../theme";
import { endsFit, type Naming, type Painted, type TimeNotes, timeChart } from "./time-chart";
import { type TimePlot, valuesOf } from "./time-plot";

// Values over time as lines. Each line is named where it ends, with its last value; a period
// still running is dotted; the comparison period is drawn behind in the same colour; and with
// `focus`, only the series that matter keep their colour, the rest are grey context.

export type LineOptions = Header &
	TimeNotes & {
		curve?: Curve;
		/** Where series are named: at their lines' ends (the default with room), or in a legend. */
		labels?: Naming;
		/** A wash under the line. On for a single series. */
		wash?: boolean;
		/** Keep zero on the axis even when the values sit far above it. */
		zero?: boolean;
		/** The series to keep in colour, by key; the others are drawn as grey context. */
		focus?: readonly string[];
	};

type Drawn = { series: Series; color: Paint; quiet: boolean };

/** Each series with its colour: the palette's, or grey when another series has the focus. */
function drawnOf(table: TimeTable, options: LineOptions): Drawn[] {
	const paints = paintsOf(table.series);
	const focus = options.focus;
	return table.series.map((series, i) => {
		const quiet = focus !== undefined && !focus.includes(series.key);
		return { series, quiet, color: quiet ? MUTED : (paints[i] ?? MUTED) };
	});
}

/** At the ends when there is room; else a legend for several series, and nothing for one. */
function namingOf(drawn: readonly Drawn[], options: LineOptions, env: Env): Naming {
	if (options.labels !== undefined) return options.labels;
	const named = drawn.filter((d) => !d.quiet).length;
	if (endsFit(named, options, env)) return "end";
	return drawn.length > 1 ? "legend" : "none";
}

/** The lines: grey context first, then the series in reverse, so the first is drawn on top. */
function lines(drawn: readonly Drawn[], options: LineOptions, frame: TimePlot): Painted {
	const { plot, place, time } = frame;
	const at = { buckets: frame.buckets, center: time.center, place };
	const washed = options.wash ?? drawn.length === 1;
	const base = Math.min(plot.y + plot.height, Math.max(plot.y, place(0)));
	const order = [...drawn.filter((d) => d.quiet), ...drawn.filter((d) => !d.quiet).toReversed()];
	const nodes = order.map(
		({ series, color, quiet }): SceneNode => ({
			kind: "group",
			part: "series",
			key: series.key,
			...(quiet ? { opacity: 0.5 } : {}),
			children: seriesLine(series, at, {
				color,
				curve: options.curve ?? "straight",
				...(quiet ? { quiet } : {}),
				...(washed && !quiet ? { washTo: base } : {}),
			}),
		}),
	);
	return {
		nodes,
		labelY: (i) => {
			const value = drawn[i]?.series.values.findLast((v) => v !== null) ?? null;
			return value === null ? undefined : place(value);
		},
		dotY: (series, i) => pointsOf(series.values, at)[i]?.y,
	};
}

/** A line chart of series over time. */
export function lineChart(given: TimeTable, options: LineOptions, env: Env): Scene {
	const table = cleanTable(given);
	const drawn = drawnOf(table, options);
	return timeChart(
		{
			what: "Line chart",
			table,
			header: options,
			notes: options,
			paints: drawn.map((d) => d.color),
			naming: namingOf(drawn, options, env),
			named: drawn.flatMap((d, i) => (d.quiet ? [] : [i])),
			values: valuesOf(table),
			zero: options.zero === true ? "always" : "near",
			bands: false,
		},
		env,
		(frame) => lines(drawn, options, frame),
	);
}
