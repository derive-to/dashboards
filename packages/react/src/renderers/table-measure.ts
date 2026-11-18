import { displayOf, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { isValue } from "../columns";
import { formatCell } from "../format";
import { answerIds } from "./entries";
import type { TileRendererProps } from "./props";
import type { Measured } from "./table-cells";
import { isSummary, measurable, rangeOf, scaleOf } from "./table-scale";

// What a table's widget asks of its value columns beyond their numbers (a bar, a shade), worked
// out once for an answer: what each such column is measured against, and each of its values as
// it is written, so a cell is formatted once.

type Asked = Pick<TileRendererProps, "answer" | "widget" | "messages"> & {
	locale: string | undefined;
};

/** One column's measure: its scale, its values as written, by row, and the room the longest takes. */
function measure(
	asked: Asked,
	at: number,
	column: ResultColumn,
	draws: { bar: boolean; shaded: boolean },
): Measured {
	const { rows } = asked.answer;
	const texts = rows.map((cells) => formatCell(cells[at] ?? null, column, asked));
	const scale = scaleOf(rows, at, column);
	return {
		scale,
		chars: texts.reduce((most, text) => Math.max(most, text.length), 0),
		texts,
		// A bar says how a value stands beside the others: with nothing to measure against, none is drawn.
		bar: draws.bar && measurable(scale),
		heat: draws.shaded ? rangeOf(rows, at) : undefined,
	};
}

/**
 * The value columns a widget draws beyond their numbers, by column id. `display.bars` and
 * `display.heat` name entries as the widget's query does, or as the answer does.
 */
export function measuredOf(asked: Asked): ReadonlyMap<string, Measured> {
	const display = displayOf("table", asked.widget.display);
	const answerId = answerIds(asked.widget);
	const bars = new Set((display.bars ?? []).map((entry) => answerId(entry)));
	const heat = new Set((display.heat ?? []).map((entry) => answerId(entry)));
	return new Map(
		asked.answer.columns.flatMap((column, at): [string, Measured][] => {
			const draws = { bar: bars.has(column.id), shaded: heat.has(column.id) };
			if (!isValue(column) || !(draws.bar || draws.shaded)) return [];
			return [[column.id, measure(asked, at, column, draws)]];
		}),
	);
}

/** The most rows of a table drawn at once; a button under them draws the rest. */
export const ROWS_DRAWN = 500;

/**
 * The rows drawn, of the rows in a viewer's order: all of a table of `ROWS_DRAWN` rows or
 * fewer, or once the viewer asked for all; else the first of them, with the rows that fold
 * dimensions (Other, a total) still under them.
 */
export function drawnOf(
	order: readonly number[],
	rows: readonly (readonly ResultCell[])[],
	whole: boolean,
): readonly number[] {
	if (whole || order.length <= ROWS_DRAWN) return order;
	const folds = order.slice(ROWS_DRAWN).filter((place) => isSummary(rows[place] ?? []));
	return [...order.slice(0, ROWS_DRAWN), ...folds];
}
