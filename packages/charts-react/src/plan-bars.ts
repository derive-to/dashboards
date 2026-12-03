import {
	type BarOptions,
	barChart,
	type Measure,
	type Reference,
} from "@derive-to/dashboards-charts";
import { displayOf, type ResultColumn } from "@derive-to/dashboards-core";
import {
	answerIds,
	type Drawn,
	type Series,
	type TileRendererProps,
} from "@derive-to/dashboards-react";
import { categoryOf, type Split } from "./answer-rows";
import { barRowsOf, type From, levelIn, onScaleOf, pointsIn, withoutColumn } from "./from-answer";
import { type Planner, planner } from "./plan-of";
import { byKey, type Kind, leftOut, noValue, oneOf, type Plan } from "./plan-parts";
import { withNotes } from "./plan-time";

// Bars by category: one value per category, ranked or in the answer's order, each read against
// a tick when the widget names what to read it against, as a goal when it asks; or every bar read
// around one level the widget names; with the names inside the bars when it asks. An option the
// tile cannot draw is left out and said under the chart, never dropped in silence.

/**
 * What the bars hold and what they leave to the table. A summed split's parts are each inside
 * every bar: they are what it adds up, never left out. Otherwise the series after the first (the
 * rest of a split, or the measures after the first) are not drawn, the first few named and the
 * rest counted, as is every value the answer itself does not draw.
 */
function barsTold(
	props: TileRendererProps,
	at: { drawn: Drawn; series: readonly Series[]; split: Split },
) {
	const labels = at.series.map((s) => s.label);
	const summed = at.split === "summed";
	return {
		...(summed ? { summed: labels } : {}),
		notDrawn: leftOut(summed ? [] : labels.slice(1), { drawn: at.drawn, props }),
	};
}

/** Whether the widget's own query says the order of its rows. */
const ordered = (props: TileRendererProps) => (props.widget.queries.main?.order ?? []).length > 0;

/**
 * The order of bars by category: by value for a bar tile, unless its x column is a time
 * (grouped with no grain, it has no time axis and still reads in time order) or its query
 * gives an order of its own (lowest first, by name), which the bars then follow; as given for
 * every other kind, which was asked to follow the answer's order.
 */
const sortOf = (props: TileRendererProps, kind: Kind) =>
	kind === "bar" && props.answer.columns[0]?.type !== "time" && !ordered(props)
		? ("value" as const)
		: ("given" as const);

/**
 * The series a bar tile reads its bars against (`display.against`, named as the widget's query
 * names it or as the answer does): its values are ticks on the bars, not bars of their own.
 * None for a tile that names none, names what the answer lacks, or splits its bars. None either
 * for one with no bar to stand on (it names the one value drawn), or read in another unit than
 * the bars (a count against a rate): a tick is a place on the bars' own scale. Such a value is
 * drawn or left to the table as any other is.
 */
function againstOf(props: TileRendererProps, drawn: Drawn): Series | undefined {
	const named = displayOf("bar", props.widget.display).against;
	if (named === undefined || drawn.split) return undefined;
	const id = answerIds(props.widget)(named);
	const mark = drawn.series.find((s) => s.column.id === id);
	const bar = drawn.series.find((s) => s !== mark);
	if (mark === undefined || bar === undefined) return undefined;
	if (bar.axis === mark.axis) return mark;
	const goal = displayOf("bar", props.widget.display).goal === true;
	return goal && mark.column.role === "calc" && onScaleOf(mark.column, bar.column)
		? mark
		: undefined;
}

/** What a tile asks of its bars beyond `against` and a level: a goal, names inside, shading. */
type Asked = { goal: boolean; inside: boolean; shade: boolean };

/** What a bar tile asks of its bars by category; any other kind asks none of it. */
function askedOf(props: TileRendererProps, kind: Kind): Asked {
	if (kind !== "bar") return { goal: false, inside: false, shade: false };
	const display = displayOf("bar", props.widget.display);
	return {
		goal: display.goal === true,
		inside: display.namesInside === true,
		shade: display.shade === true,
	};
}

/**
 * The level a widget names (`display.around`), read out of the answer before anything is drawn
 * (`levelIn`): its label, and its one value and column, or why it is none.
 */
export type Around = { label: string } & (
	| { column: ResultColumn; value: number }
	| { why: string }
);

/** What a bar or line tile is planned from: the answer's data, and the level its widget names. */
export type LevelFrom = From & { around?: Around | undefined };

/** The entry a kind's widget names as the level it is read around: a bar's or a line's. */
function aroundNamed(props: TileRendererProps, kind: Kind): string | undefined {
	if (kind === "bar") return displayOf("bar", props.widget.display).around;
	return kind === "line" ? displayOf("line", props.widget.display).around : undefined;
}

/**
 * A kind's planner that first reads the level its widget names: a level (one value in every row)
 * is taken out of the answer (`withoutColumn`), so it is never drawn as a value, and handed to
 * the plan; an entry that is none stays in the answer, drawn as any value is, and the plan is
 * told why it is no level. The rows keep their places, so a mark opens the answer's own row.
 */
export const leveled =
	(
		kind: Kind,
		plan: (props: TileRendererProps, drawn: Drawn, from: LevelFrom) => Plan | undefined,
	): Planner =>
	(props) => {
		const named = aroundNamed(props, kind);
		if (named === undefined) return planner(kind, plan)(props);
		const id = answerIds(props.widget)(named);
		const read = levelIn(props.answer, id);
		const label = props.answer.columns.find((c) => c.id === id)?.label ?? named;
		const around: Around = { label, ...read };
		const answer = "value" in read ? withoutColumn(props.answer, id) : props.answer;
		return planner(kind, (own, drawn, from) => plan(own, drawn, { ...from, around }))({
			...props,
			answer,
		});
	};

/** The level a tile reads its bars around, as the chart takes it; or what the tile says of it. */
type Level = { reference: Reference } | { note: string };

/**
 * The level the bars are read around, of the one the widget names: none when it names none.
 * Left out, with what the tile says of it, where it is no level (`levelIn`), where the bars are
 * read against a tick of their own (a bar is read against one thing), where they are split, and
 * where it is in another unit than the bars: a level is a place on their own scale.
 */
function levelOf(
	around: Around | undefined,
	at: { drawn: Drawn; mark: Series | undefined; first: Series },
): Level | undefined {
	if (around === undefined) return undefined;
	const not = (why: string) => ({ note: `The bars are not read around ${around.label}: ${why}.` });
	if ("why" in around) return not(around.why);
	if (at.mark !== undefined) return not(`they are read against ${at.mark.label}`);
	if (at.drawn.split) return not("they are split");
	if (!onScaleOf(around.column, at.first.column)) return not("it is in another unit than the bars");
	return { reference: { value: around.value, label: around.label } };
}

/** What the bars are read against, as the chart is asked: a goal, names inside, a level. */
type Reading = { goal: boolean; inside: boolean; level: Level | undefined };

/**
 * What a tile says of the options it asked its bars for and left out: a goal with nothing to
 * read the bars against, names inside beside a goal (the chart has no room for both), a level it
 * reads none around, and shading, which only columns over time take.
 */
function barNotes(asked: Asked, reading: Reading): string[] {
	const { level } = reading;
	return [
		...(asked.goal && !reading.goal
			? ["No goal is drawn: there is no value to read the bars against."]
			: []),
		...(asked.inside && !reading.inside
			? ["The names are beside the bars: a goal leaves no room for them inside."]
			: []),
		...(level !== undefined && "note" in level ? [level.note] : []),
		...(asked.shade ? ["The bars are not shaded by value: only columns over time are."] : []),
	];
}

/**
 * The chart's options for what the bars are read against: each row's tick as a goal, the names
 * inside the bars, or the level all are read around, a share's difference from it in points.
 */
function readOptions(
	reading: Reading,
	at: { measure: Measure; column: Series["column"]; props: TileRendererProps },
): Pick<BarOptions, "goal" | "names" | "around" | "points"> {
	const { level } = reading;
	const around = level !== undefined && "reference" in level ? level.reference : undefined;
	const points = around === undefined && !reading.goal ? undefined : pointsIn(at.column, at.props);
	return {
		...(reading.goal ? { goal: true } : {}),
		...(reading.inside ? { names: "inside" as const } : {}),
		...(around === undefined ? {} : { around }),
		...(points === undefined || at.measure.share !== true ? {} : { points }),
	};
}

/**
 * Bars by category, of what `categoryOf` draws: a split summed where it adds up, else its first
 * part; of several measures the first, and the one a widget names to read the bars against is a
 * tick on each. A bar tile ranks the bars, empty rows after those with a value; any other kind
 * keeps the answer's order. Either way the chart puts Other last.
 */
export function byCategory(
	props: TileRendererProps,
	drawn: Drawn,
	kind: Kind,
	from: LevelFrom,
): Plan | undefined {
	const mark = againstOf(props, drawn);
	const rest = drawn.series.filter((s) => s !== mark);
	const drew = categoryOf(rest, { split: drawn.split, format: props });
	const [first] = rest;
	if (drew === undefined || first === undefined) return undefined;
	const asked = askedOf(props, kind);
	const level = levelOf(from.around, { drawn, mark, first });
	const goal = asked.goal && mark !== undefined;
	const reading = { goal, inside: asked.inside && !goal, level };
	const notes = barNotes(asked, reading);
	const { split, series, measure } = drew;
	const bars = barRowsOf(drawn, { ...from, series });
	const rows = bars.data.map((row) => {
		const point = bars.pointOf.get(row.key ?? row.label);
		const at =
			mark === undefined || point === undefined ? undefined : drawn.points[point]?.[mark.key];
		return typeof at === "number" ? { ...row, against: at } : row;
	});
	const slot = split === "summed" || first.slot === undefined ? {} : { slot: first.slot };
	const against = mark === undefined ? {} : { againstLabel: mark.label };
	const read = readOptions(reading, { measure, column: first.column, props });
	const options = { measure, sort: sortOf(props, kind), ...slot, ...against, ...read };
	return {
		drawn,
		drew: "bar",
		lying: true,
		draw: (env) => withNotes(barChart(rows, options, env), notes),
		pointOf: byKey(bars.pointOf),
		...oneOf(series),
		...barsTold(props, { drawn, series: rest, split }),
		points: rows.length,
		empty: rows.every((row) => noValue(row.value)),
	};
}
