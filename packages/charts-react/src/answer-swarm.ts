import type { Measure, SwarmPoint } from "@derive-to/dashboards-charts";
import { toSeries } from "@derive-to/dashboards-react";
import { type AnswerCell, cellsOf, rowsBy, valueAt } from "./answer-cells";
import { checkRead, type RowAt, type Shape, shapeOf } from "./answer-check";
import type { AnswerOf } from "./answer-rows";
import { measureOf } from "./from-answer";
import { toldApart } from "./point-keys";

// A tile's answer read as a swarm: each row a point, a value of the first field, lying where its
// first value says; a second field is the group each point is in, and a second value its size.
// It is read as the dashboards read a split (`toSeries`): a point named as the tile names it and
// keyed by its raw cell, as a bar by category is (a cell met again, in a second group, by how
// many times it has come: "#2"); a group by its name. A decimal the answer gives as text is taken
// by its digits, so a median or an end is written with every one.

/** What a swarm reads of an answer. */
const SWARM: Shape = {
	fields: [1, 2],
	values: [1, 2],
	expected:
		"one or two fields to group by (the points, then their groups) and one or two values (where a point lies, then its size)",
};

/** An answer read as a swarm, with its measures and the way back from a dot to the answer. */
export type AnswerSwarm = {
	/**
	 * A point a row of the answer, in its order: keyed by its raw cell (`keyAt` says a row's key,
	 * for `focus`), named as the tile names it, with its value (a number, or a decimal's own
	 * digits as the answer gives them), its group's name and palette place when the answer has a
	 * second field, and its size when it has a second value.
	 */
	points: SwarmPoint[];
	/** How the values read, from the first value's column (`measureOf`). */
	measure: Measure;
	/** How the sizes read, from the second value's column, when there is one: the swarm's `size`. */
	size?: Measure;
	/** The answer's row behind a dot; none for a dot that holds several points. */
	rowAt: RowAt;
	/**
	 * The key of the point an answer's row is, by the row's place in `answer.rows`, to keep it in
	 * colour, the row found by its cells as the host knows them: `focus: key === undefined ? [] :
	 * [key]`. None for a row that is no point (a total), or a place no row has (-1, for a row not
	 * found).
	 */
	keyAt: (row: number) => string | undefined;
};

/** Each cell with its key: its point's, told apart when it comes again (`toldApart`). */
function keyed(cells: readonly AnswerCell[]): { cell: AnswerCell; key: string }[] {
	const keyOf = toldApart();
	return cells.map((cell) => ({ cell, key: keyOf(cell.key) }));
}

/**
 * A tile's answer read as a swarm (`swarmChart`): a field of points and one value, and a field
 * of groups and a value of sizes when it has them. What is no answer, an answer of another
 * shape, or a locale that is none, is refused with a `ChartInputError` that says what it has.
 */
export function answerSwarm({ answer, slots, ...format }: AnswerOf): AnswerSwarm {
	checkRead(answer, format);
	const {
		fields,
		values: [value, size],
	} = shapeOf(answer, SWARM);
	const drawn = toSeries(answer, format, slots);
	const grouped = fields.length > 1;
	// Grouped, every series is a group of the one value; else the value is the first series.
	const cells = keyed(
		cellsOf(
			drawn,
			drawn.series.filter((series) => series.column === value),
		),
	);
	const points = cells.map(({ cell, key }) => ({
		key,
		label: cell.point.x,
		value: valueAt(answer, cell.row, value),
		...(grouped ? { group: cell.series.label } : {}),
		// A group keeps its place in the dashboard's book, so it wears one colour on every tile.
		...(grouped && cell.series.slot !== undefined ? { slot: cell.series.slot } : {}),
		...(size === undefined ? {} : { size: valueAt(answer, cell.row, size) }),
	}));
	const keys = new Map(cells.map(({ cell, key }) => [cell.row, key]));
	return {
		points,
		measure: measureOf(value, format),
		...(size === undefined ? {} : { size: measureOf(size, format) }),
		rowAt: rowsBy(new Map(cells.map(({ cell, key }) => [key, cell.row]))),
		keyAt: (row) => keys.get(row),
	};
}
