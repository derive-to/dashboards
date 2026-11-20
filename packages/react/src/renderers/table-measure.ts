import { displayOf, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { isValue } from "../columns";
import { formatCell } from "../format";
import { answerIds } from "./entries";
import type { TileRendererProps } from "./props";
import type { Measured } from "./table-cells";
import { isSummary, measurable, rangeOf, scaleOf } from "./table-scale";

// What a table's widget asks of its value columns beyond their numbers (a bar, a shade), worked
// out once for an answer and the rows drawn: what each such column is measured against, and
// each drawn value as it is written, so a cell is formatted once and an undrawn one never.

type Asked = Pick<TileRendererProps, "answer" | "widget" | "messages"> & {
	locale: string | undefined;
	/** The places of the rows drawn, when they are not all of them: only those are written out. */
	drawn: readonly number[] | undefined;
};

/** One column's measure: its scale over every row, and the values of the rows drawn as written, with the room the longest takes. */
function measure(
	asked: Asked,
	at: number,
	column: ResultColumn,
	draws: { bar: boolean; shaded: boolean },
): Measured {
	const { rows } = asked.answer;
	const places = asked.drawn ?? rows.map((_, place) => place);
	const texts = new Map(
		places.map((place) => [place, formatCell(rows[place]?.[at] ?? null, column, asked)]),
	);
	const scale = scaleOf(rows, at, column);
	return {
		scale,
		chars: Math.max(0, ...[...texts.values()].map((text) => text.length)),
		texts,
		// A bar says how a value stands beside the others: with nothing to measure against, none is drawn.
		bar: draws.bar && measurable(scale),
		heat: draws.shaded ? rangeOf(rows, at) : undefined,
	};
}

const NO_MEASURES: ReadonlyMap<string, Measured> = new Map();

/**
 * The value columns a widget draws beyond their numbers, by column id. `display.bars` and
 * `display.heat` name entries as the widget's query does, or as the answer does.
 */
export function measuredOf(asked: Asked): ReadonlyMap<string, Measured> {
	const display = displayOf("table", asked.widget.display);
	if ((display.bars?.length ?? 0) === 0 && (display.heat?.length ?? 0) === 0) return NO_MEASURES;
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

/** The rows of a table drawn at first, and the rows each press of its button draws more of. */
export const ROWS_DRAWN = 500;

/**
 * The rows drawn at first by a table or a list that is as tall as what it holds (`fit`): enough
 * to rank by, few enough that its tile stays about a screen's worth. Its button draws the rest.
 */
export const ROWS_FITTED = 12;

/**
 * The rows drawn, of the rows in a viewer's order: all of a table of `limit` rows or fewer,
 * else the first `limit` of them, with the rows that fold dimensions (Other, a total) still
 * under them.
 */
export function drawnOf(
	order: readonly number[],
	rows: readonly (readonly ResultCell[])[],
	limit: number,
): readonly number[] {
	if (order.length <= limit) return order;
	const folds = order.slice(limit).filter((place) => isSummary(rows[place] ?? []));
	return [...order.slice(0, limit), ...folds];
}
