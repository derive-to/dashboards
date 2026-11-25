import { checkInput, cleanTable, HEADER, keysOf, NOTES } from "../data/clean";
import { ChartInputError } from "../data/input-error";
import type { Env, Header, TimeTable, ValueIn } from "../data/types";
import type { Scene } from "../scene/types";
import { OTHER, paintAt, paintsOf } from "../theme";
import { type LineSeries, lineNodes } from "./line-marks";
import {
	type Curve,
	inFirstUnit,
	type Naming,
	namingOf,
	type TimeNotes,
	timeChart,
	valuesOf,
} from "./time-chart";

// Values over time as lines. Each line is named where it ends, with its last value; a period
// still running is dotted; the comparison period is drawn behind in the same colour; and with
// `focus`, only the series that matter keep their colour, the rest are grey context.

export type LineOptions = Header &
	TimeNotes & {
		curve?: Curve;
		/** Where series are named: at their lines' ends (the default with room), or in a legend. */
		naming?: Naming;
		/** A wash under the line. On for a single series. */
		wash?: boolean;
		/** Keep zero on the axis even when the values sit far above it. */
		zero?: boolean;
		/** The series to keep in colour, by key; the others are drawn as grey context. */
		focus?: readonly string[];
	};

/** Each series with its colour: the palette's, or grey when another series has the focus. */
function linesOf(table: TimeTable, options: LineOptions): LineSeries[] {
	const paints = paintsOf(table.series);
	const focus = options.focus;
	// A key that names no series would grey every series: refused, with the keys there are.
	const keys = table.series.map((s) => s.key);
	for (const [i, key] of (focus ?? []).entries())
		if (!keys.includes(key))
			throw new ChartInputError(
				`focus[${String(i)}]`,
				`Expected a series key: ${keys.join(", ")}.`,
			);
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
	focus: true,
});

/** A line chart of series over time. */
export function lineChart(given: TimeTable<ValueIn>, options: LineOptions, env: Env): Scene {
	const checked = checkInput({ what: "table", data: given }, options, env, { known: KEYS });
	const { table, left } = inFirstUnit(cleanTable(checked));
	const lines = linesOf(table, options);
	const bright = lines.flatMap((d, i) => (d.quiet ? [] : [i]));
	return timeChart(
		{
			what: "Line chart",
			table,
			left,
			header: options,
			notes: options,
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
		(frame) => lineNodes(lines, { frame, curve: options.curve, wash: options.wash }),
	);
}
