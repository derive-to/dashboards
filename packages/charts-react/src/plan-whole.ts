import { type BarRow, PALETTE, partsChart } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import {
	chartColors,
	type Drawn,
	type TileRendererProps,
	valueColumns,
} from "@derive-to/dashboards-react";
import { fieldsOf } from "./answer-check";
import { answerRows } from "./answer-rows";
import { COLUMNS } from "./columns-picture";
import type { From } from "./from-answer";
import { byCategory } from "./plan-bars";
import { byKey, leftOut, noValue, type Plan } from "./plan-parts";
import { hasTimeAxis, instead, overTime } from "./plan-time";

// A whole and its parts as one bar: a field's values are the parts, the answer's first value
// their sizes, read as a host's own renderer reads them (`answerRows`), so a part is named, keyed
// and coloured as on every other tile, and a decimal keeps its digits. A part is one row of the
// answer, which a click opens (Other too, where the answer's limit folded it into a row); a part
// that sums a second field's values, and an Other the chart folds itself, stand for many rows
// and open nothing. The parts run largest first, as a bar tile's bars do, unless the
// field is a time. A measure that does not add up has no whole: the chart says so where the bar
// would be. An answer the kind cannot read as parts is drawn as a bar tile draws it, and named
// so: over time as columns (a parts bar has no time axis), with no field to group by as bars.

/**
 * The parts with their places in the palette: the dashboard's book places a field's values past
 * the palette's last (a seventh status), which a parts chart refuses, so each takes the colour
 * the other tiles paint its place with (`chartColors`), apart from the others while the palette
 * lasts. A part the widget colours itself (`display.colors`, by its name) wears that. The chart
 * folds what is past the palette into Other.
 */
function inPalette(rows: readonly BarRow[], own: From["colors"]): BarRow[] {
	const colors = chartColors(rows, PALETTE);
	return rows.map((row, at) => {
		const { slot: _book, ...rest } = row;
		const color = own?.[row.label];
		if (color !== undefined) return { ...rest, color };
		const slot = colors[at];
		return slot === undefined ? rest : { ...rest, slot };
	});
}

/** The parts of the answer's first value by its field, as one bar. None for an answer read otherwise. */
function partsOf(props: TileRendererProps, drawn: Drawn, own: From["colors"]): Plan | undefined {
	const { answer, slots, locale, percentPlaces, messages, timeZone } = props;
	const read = answerRows({ answer, slots, locale, percentPlaces, messages, timeZone });
	const names = displayOf("parts", props.widget.display).namesUnder === true ? "under" : "over";
	const sort = answer.columns[0]?.type === "time" ? "given" : "value";
	const entry = valueColumns(answer.columns)[0]?.id;
	const rows = inPalette(read.rows, own);
	return {
		drawn,
		drew: "parts",
		natural: true,
		draw: (env) => partsChart(rows, { measure: read.measure, sort, names }, env),
		// A part opens its row by the reader's own way back (`rowAt`); it is no point of a series.
		pointOf: byKey(new Map()),
		rowAt: read.rowAt,
		...(entry === undefined ? {} : { entry }),
		notDrawn: leftOut(
			read.unused.map((column) => column.label),
			{ drawn, props },
		),
		points: rows.length,
		// A part's value is a number or a decimal's own digits; one that is no finite number is none.
		empty: rows.every((row) => typeof row.value !== "string" && noValue(row.value)),
	};
}

/**
 * A parts tile's plan: the parts of a whole where the answer is a field's values and a value;
 * over time, columns; with no field to group by, bars.
 */
export function wholePlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	if (hasTimeAxis(props)) {
		const fallback =
			overTime(props, drawn, COLUMNS, from) ?? byCategory(props, drawn, "parts", from);
		return instead(fallback, "A parts bar has no time axis: it splits the whole period");
	}
	if (fieldsOf(props.answer).length === 0) {
		return instead(
			byCategory(props, drawn, "parts", from),
			"A parts bar needs a field to group by: one part for each of its values",
		);
	}
	return valueColumns(props.answer.columns).length > 0
		? partsOf(props, drawn, from.colors)
		: undefined;
}
