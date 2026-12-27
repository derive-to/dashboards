import { type LineOptions, lineChart, type Reference } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import {
	answerIds,
	type Drawn,
	type Series,
	type TileRendererProps,
} from "@derive-to/dashboards-react";
import { onScaleOf, pointsIn } from "../from-answer";
import { type Around, byCategory, leveled } from "../plan-bars";
import { firstAxis, type OverTime, overTime, withNotes } from "../plan-time";
import { Tile } from "../tiles";

// A line tile: lines over time, one read around a level or two filled between when the widget
// asks; by category, bars in the answer's order. An option the tile cannot draw is left out and
// said under the chart, never dropped in silence.

/** A fill between lines, as the chart is asked for it, and whose series carry the period before; or what the tile says of it. */
type Fill =
	| { between: readonly [string] | readonly [string, string]; previous: string[] }
	| { note: string };

/** The drawn series a name of the widget's query means, with the label the answer gives it. */
function namedSeries(props: TileRendererProps, drawn: Drawn, name: string) {
	const id = answerIds(props.widget)(name);
	const label = props.answer.columns.find((c) => c.id === id)?.label ?? name;
	return { series: drawn.series.find((s) => s.column.id === id), label };
}

/**
 * What a widget's `display.between` fills: between the two lines its entries are drawn as, or
 * between one line and its own comparison period, which then carries that period's values
 * (`previous`). Nothing, with what the tile says of it, for split lines (the entries name values,
 * not parts), for more than two entries or one named twice, for an entry not drawn as a line on
 * the first axis, and for one entry when the query compares with no period.
 */
function fillOf(props: TileRendererProps, drawn: Drawn, names: readonly string[]): Fill {
	const not = (why: string) => ({ note: `Nothing is filled between: ${why}.` });
	if (drawn.split) return not("the lines are split");
	if (names.length > 2) return not("it names one or two values");
	const left = firstAxis(drawn);
	const named = names.map((name) => namedSeries(props, drawn, name));
	const missing = named.find(({ series }) => series === undefined || !left.includes(series));
	if (missing !== undefined) return not(`${missing.label} is not drawn as a line`);
	const keys = named.flatMap(({ series }) => (series === undefined ? [] : [series.key]));
	const [first, second] = keys;
	if (first === undefined) return not("it names one or two values");
	if (second === first) return not(`it names ${named[0]?.label ?? first} twice`);
	if (second !== undefined) return { between: [first, second], previous: [] };
	if (props.answer.compare === undefined)
		return not("filling to the period before needs a period to compare with");
	return { between: [first], previous: [first] };
}

/** The fill a widget asks for, when it names one: an empty list names none. */
function fillAsked(props: TileRendererProps, drawn: Drawn): Fill | undefined {
	const names = displayOf("line", props.widget.display).between ?? [];
	return names.length === 0 ? undefined : fillOf(props, drawn, names);
}

/**
 * The level one line is read around, of the one the widget names (read out of the answer before
 * it is drawn: `leveled`): none when it names none. Left out, with what the tile says of it,
 * where it is no level, where the lines are filled between (a line is read against one thing),
 * where they are split or more than one, and where it is in another unit than the line.
 */
function levelOf(
	around: Around | undefined,
	at: { drawn: Drawn; filled: boolean },
): { reference: Reference } | { note: string } | undefined {
	if (around === undefined) return undefined;
	const not = (why: string) => ({ note: `The line is not read around ${around.label}: ${why}.` });
	const lines = firstAxis(at.drawn);
	const [line] = lines;
	if ("why" in around) return not(around.why);
	if (at.filled) return not("the lines are filled between instead");
	if (at.drawn.split) return not("the lines are split");
	if (lines.length > 1)
		return not(`one line is read around a level, and the tile draws ${String(lines.length)}`);
	if (line === undefined || !onScaleOf(around.column, line.column))
		return not("it is in another unit than the line");
	return { reference: { value: around.value, label: around.label } };
}

/** What a line tile asks its chart for, the series that carry their period before, and what it says of what it left out. */
type Reading = {
	options: Pick<LineOptions, "between" | "around" | "points" | "zero" | "joinGaps">;
	previous: string[];
	notes: string[];
};

/** The note each of a fill and a level carries when the tile left it out. */
const notesOf = (said: readonly ({ note: string } | object | undefined)[]) =>
	said.flatMap((one) => (one !== undefined && "note" in one ? [one.note] : []));

/**
 * How a line's gap from what it is read against is written when its values are shares: in
 * points, in the dashboards' words; none when it is read against nothing, or is no share.
 */
function pointsOf(props: TileRendererProps, drawn: Drawn, reads: boolean) {
	const [line]: readonly (Series | undefined)[] = firstAxis(drawn);
	const points = !reads || line === undefined ? undefined : pointsIn(line.column, props);
	return points === undefined ? {} : { points };
}

/** How the widget asks its lines to be drawn: from zero, and on over a gap. */
function drawnAs(props: TileRendererProps): Pick<LineOptions, "zero" | "joinGaps"> {
	const { fromZero, joinGaps } = displayOf("line", props.widget.display);
	return {
		...(fromZero === true ? { zero: true } : {}),
		...(joinGaps === true ? { joinGaps: true } : {}),
	};
}

/** What a line tile reads its lines against: a fill, or a level; a share's gap is written in points. */
function readingOf(props: TileRendererProps, drawn: Drawn, around: Around | undefined): Reading {
	const fill = fillAsked(props, drawn);
	const between = fill !== undefined && "between" in fill ? fill : undefined;
	const level = levelOf(around, { drawn, filled: between !== undefined });
	const reference = level !== undefined && "reference" in level ? level.reference : undefined;
	return {
		options: {
			...drawnAs(props),
			...(between === undefined ? {} : { between: between.between }),
			...(reference === undefined ? {} : { around: reference }),
			...pointsOf(props, drawn, between !== undefined || reference !== undefined),
		},
		previous: between?.previous ?? [],
		notes: notesOf([fill, level]),
	};
}

/** Lines over time, each series on the first unit's axis, read as the widget asks. */
const linesOf = (reading: Reading): OverTime => ({
	previous: reading.previous,
	picture: (_props, _drawn, data, marks) => {
		const { between, ...plain } = reading.options;
		const previous =
			between?.length === 1 ? data.series.find((s) => s.key === between[0]) : undefined;
		const missing =
			previous !== undefined && previous.previous?.some((value) => value !== null) !== true;
		const notes = missing
			? [
					...reading.notes,
					"Nothing is filled between: the comparison has no values for these periods.",
				]
			: reading.notes;
		return {
			drew: "line",
			draw: (table, env) => {
				const options = missing ? plain : reading.options;
				const events = marks.length === 0 ? {} : { events: marks };
				return withNotes(lineChart(table, { ...options, ...events }, env), notes);
			},
		};
	},
});

/** What a line tile draws of its answer, the level it names read out of the answer first. */
export const linePlan = leveled(
	"line",
	(props, drawn, from) =>
		overTime(props, drawn, linesOf(readingOf(props, drawn, from.around)), from) ??
		byCategory(props, drawn, "line", from),
);

/** Values over time as lines; by category, bars in the answer's order. */
export const LineTile = (props: TileRendererProps) => <Tile props={props} plan={linePlan} />;
