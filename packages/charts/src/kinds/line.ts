import { checkInput, cleanTable, HEADER, keysOf, NOTES, refuseUnknownKeys } from "../data/clean";
import type { Env, Header, TimeTable, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bucketTitles } from "../scale/calendar";
import type { Scene } from "../scene/types";
import { OTHER, paintAt, paintsOf } from "../theme";
import { type FillOptions, fillOf, type LineFill } from "./line-fill";
import { type LineSeries, lineNodes } from "./line-marks";
import { fillSaid, gapItems } from "./line-words";
import {
	type Curve,
	inFirstUnit,
	type Naming,
	namingOf,
	type TimeNotes,
	type TimePlan,
	timeChart,
	valuesOf,
} from "./time-chart";

// Values over time as lines. Each line is named where it ends, with its last value; a period
// still running is dotted; the comparison period is drawn behind in the same colour; and with
// `focus`, only the series that matter keep their colour, the rest are grey context. With
// `between`, the space between two lines is filled, and with `around`, one line is read around
// a level: either way the lines run straight from value to value, so a fill meets its lines.

export type LineOptions = Header &
	TimeNotes &
	FillOptions & {
		/** How a line runs between its values. A chart that fills (`between`, `around`) draws straight lines. */
		curve?: Curve;
		/** Where series are named: at their lines' ends (the default with room), or in a legend. */
		naming?: Naming;
		/** A wash under the line. On for a single series; off where the chart fills (`between`, `around`). */
		wash?: boolean;
		/** Keep zero on the axis even when the values sit far above it. */
		zero?: boolean;
		/** Draw each line straight on over the periods it has no value for, in place of a break. */
		joinGaps?: boolean;
		/** The series to keep in colour, by key; the others are drawn as grey context. */
		focus?: readonly string[];
	};

/** Each series with its colour: the palette's, or grey when another series has the focus. */
function linesOf(table: TimeTable, options: LineOptions): LineSeries[] {
	const paints = paintsOf(table.series);
	const focus = options.focus;
	refuseUnknownKeys(focus, { keys: new Set(table.series.map((s) => s.key)), what: "a series key" });
	return table.series.map((series, i) => {
		const quiet = focus !== undefined && !focus.includes(series.key);
		return { series, quiet, color: quiet ? OTHER : paintAt(paints, i) };
	});
}

/** The keys lineChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<LineOptions>({
	...HEADER,
	...NOTES,
	curve: true,
	naming: true,
	wash: true,
	zero: true,
	joinGaps: true,
	focus: true,
	between: true,
	around: true,
	points: true,
});

/**
 * What a fill adds to the chart's plan: the level a line is read around as the first of its
 * levels, drawn and named as any reference is and so always on the axis; the sentences the
 * summary gains; and what a pointer reads of the gap at each bucket.
 */
function filled(
	fill: LineFill | undefined,
	at: { table: TimeTable; options: LineOptions; lines: readonly LineSeries[]; env: Env },
): Pick<TimePlan, "notes" | "also" | "itemAt"> {
	const { table, options, env } = at;
	if (fill === undefined) return { notes: options };
	const own = at.lines.find((d) => d.series === fill.series)?.color ?? OTHER;
	const { against } = fill;
	const levels = against.kind === "level" ? [against.level] : [];
	return {
		notes: { ...options, references: [...levels, ...(options.references ?? [])] },
		also: fillSaid(fill, table, bucketTitles(table.x, env.locale)),
		itemAt: gapItems(fill, { table, words: wordsOf(env), own }),
	};
}

/** A line chart of series over time. */
export function lineChart(given: TimeTable<ValueIn>, options: LineOptions, env: Env): Scene {
	const checked = checkInput({ what: "table", data: given }, options, env, { known: KEYS });
	const { table, left } = inFirstUnit(cleanTable(checked));
	const lines = linesOf(table, options);
	const fill = fillOf(table, options);
	const bright = lines.flatMap((d, i) => (d.quiet ? [] : [i]));
	const plan = filled(fill, { table, options, lines, env });
	return timeChart(
		{
			what: "Line chart",
			table,
			left,
			header: options,
			...plan,
			paints: lines.map((d) => d.color),
			naming: namingOf(options.naming, {
				series: lines.length,
				named: bright.length,
				atEnds: true,
				header: options,
				env,
			}),
			named: bright,
			swatch: "line",
			...(options.focus === undefined
				? {}
				: { focusLabels: lines.flatMap((d) => (d.quiet ? [] : [d.series.label])) }),
			values: valuesOf(table),
			zero: options.zero === true ? "always" : "near",
			bands: false,
		},
		env,
		(frame) =>
			lineNodes(lines, {
				frame,
				curve: options.curve,
				wash: options.wash,
				// A fill breaks where a line has no value, so the lines it is under break there too.
				join: fill === undefined && options.joinGaps === true,
				fill,
			}),
	);
}
