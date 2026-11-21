import { barChart } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import {
	answerIds,
	type Drawn,
	type Series,
	type TileRendererProps,
} from "@derive-to/dashboards-react";
import { barRowsOf, type From, measureOf } from "./from-answer";
import { byKey, type Kind, leftOut, noValue, oneOf, type Plan } from "./plan-parts";

// Bars by category: one value per category, ranked or in the answer's order, each read against
// a tick when the widget names what to read it against.

/** The bars' part of a split that is summed, or drawn alone; none when it is not split. */
type Split = "summed" | "first" | undefined;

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

/**
 * The order of bars by category: by value for a bar tile, unless its x column is a time
 * (grouped with no grain, it has no time axis and still reads in time order); as given for
 * every other kind, which was asked to follow the answer's order.
 */
const sortOf = (props: TileRendererProps, kind: Kind) =>
	kind === "bar" && props.answer.columns[0]?.type !== "time"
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
	return mark !== undefined && bar?.axis === mark.axis ? mark : undefined;
}

/**
 * Bars by category. A split of a measure that adds up is drawn whole: each bar the sum of its
 * parts, which has no one cell behind it. One that does not (a rate) cannot be summed, so its
 * first part is drawn, its measure named by its column and then that part ("Done · high"), as
 * the dashboards join a split's names. Of several measures, the first is drawn, and the one a
 * widget names to read the bars against is a tick on each. A bar tile ranks the bars, empty
 * rows after those with a value; any other kind keeps the answer's order. Either way the chart
 * puts Other last.
 */
export function byCategory(
	props: TileRendererProps,
	drawn: Drawn,
	kind: Kind,
	from: From,
): Plan | undefined {
	const mark = againstOf(props, drawn);
	const rest = drawn.series.filter((s) => s !== mark);
	const [first] = rest;
	if (first === undefined) return undefined;
	const own = measureOf(first.column, props);
	const split: Split = drawn.split ? (own.additive === false ? "first" : "summed") : undefined;
	const series = split === "summed" ? rest : [first];
	const measure = split === "first" ? { ...own, label: `${own.label} · ${first.label}` } : own;
	const bars = barRowsOf(drawn, { ...from, series });
	const rows = bars.data.map((row) => {
		const point = bars.pointOf.get(row.key ?? row.label);
		const at =
			mark === undefined || point === undefined ? undefined : drawn.points[point]?.[mark.key];
		return typeof at === "number" ? { ...row, against: at } : row;
	});
	const slot = split === "summed" || first.slot === undefined ? {} : { slot: first.slot };
	const against = mark === undefined ? {} : { againstLabel: mark.label };
	return {
		drawn,
		drew: "bar",
		lying: true,
		draw: (env) => barChart(rows, { measure, sort: sortOf(props, kind), ...slot, ...against }, env),
		pointOf: byKey(bars.pointOf),
		...oneOf(series),
		...barsTold(props, { drawn, series: rest, split }),
		points: rows.length,
		empty: rows.every((row) => noValue(row.value)),
	};
}
