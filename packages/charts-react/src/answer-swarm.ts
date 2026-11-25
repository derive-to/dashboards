import type { Measure, SwarmPoint, Value } from "@derive-to/dashboards-charts";
import type { ResultColumn } from "@derive-to/dashboards-core";
import { plotValue, toSeries } from "@derive-to/dashboards-react";
import { type AnswerCell, cellsOf, rowsBy } from "./answer-cells";
import { type Answer, checkAnswer, type RowAt, type Shape, shapeOf } from "./answer-check";
import type { AnswerOf } from "./answer-rows";
import { measureOf } from "./from-answer";

// A tile's answer read as a swarm: each row a point, a value of the first field, lying where its
// first value says; a second field is the group each point is in, and a second value its size.
// It is read as the dashboards read a split (`toSeries`): a point named as the tile names it and
// keyed by its raw cell, as a bar by category is (a cell met again, in a second group, by how
// many times it has come: "#2"); a group by its name.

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
	 * A point a row of the answer, in its order: keyed by its raw cell as JSON (so `focus:
	 * [JSON.stringify(cell)]` keeps one in colour), named as the tile names it, with its value,
	 * its group's name when the answer has a second field, and its size when it has a second value.
	 */
	points: SwarmPoint<Value>[];
	/** How the values read, from the first value's column (`measureOf`). */
	measure: Measure;
	/** How the sizes read, from the second value's column, when there is one: the swarm's `size`. */
	size?: Measure;
	/** The answer's row behind a dot; none for a dot that holds several points. */
	rowAt: RowAt;
};

/** A cell of the answer's row as a number, or none. */
const cellNumber = (answer: Answer, row: number, column: ResultColumn) =>
	plotValue(answer.rows[row]?.[answer.columns.indexOf(column)] ?? null);

/** Each cell with its key: its point's, told apart by how many times it has come when it comes again. */
function keyed(cells: readonly AnswerCell[]): { cell: AnswerCell; key: string }[] {
	const seen = new Map<string, number>();
	return cells.map((cell) => {
		const times = (seen.get(cell.key) ?? 0) + 1;
		seen.set(cell.key, times);
		return { cell, key: times === 1 ? cell.key : `${cell.key}#${String(times)}` };
	});
}

/**
 * A tile's answer read as a swarm (`swarmChart`): a field of points and one value, and a field
 * of groups and a value of sizes when it has them. What is no answer, or an answer of another
 * shape, is refused with a `ChartInputError` that says what it has.
 */
export function answerSwarm({ answer, slots, ...format }: AnswerOf): AnswerSwarm {
	checkAnswer(answer);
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
		value: cellNumber(answer, cell.row, value),
		...(grouped ? { group: cell.series.label } : {}),
		...(size === undefined ? {} : { size: cellNumber(answer, cell.row, size) }),
	}));
	return {
		points,
		measure: measureOf(value, format),
		...(size === undefined ? {} : { size: measureOf(size, format) }),
		rowAt: rowsBy(new Map(cells.map(({ cell, key }) => [key, cell.row])), "stop"),
	};
}
