import { type FlowData, type FlowNode, type Measure, pairKey } from "@derive-to/dashboards-charts";
import { isMark, type ResultCell } from "@derive-to/dashboards-core";
import { toSeries } from "@derive-to/dashboards-react";
import { cellsOf, rowsBy, valueAt } from "./answer-cells";
import { checkRead, type RowAt, refuseRepeats, type Shape, shapeOf } from "./answer-check";
import type { AnswerOf } from "./answer-rows";
import { measureOf } from "./from-answer";

// A tile's answer read as a flow: each row a path, from a value of the first field to a value of
// the second, carrying the one value. A node is one value, whichever field it is a value of, so
// a stage reached in one row and left in another is one node: a node's key is its raw cell, as a
// bar by category's is. A value that is no one thing (no value, Other) is a node of its field
// alone. Each node is named as the tile names it, and each path leads back to its row. Two rows
// for one path are refused, as the flow refuses two links for one pair. A decimal the answer
// gives as text is taken by its digits, so a node's total says what its paths say.

/** What a flow reads of an answer. */
const FLOW: Shape = {
	fields: [2, 2],
	values: [1, 1],
	expected: "two fields to group by (where a path comes from, then where it goes) and one value",
};

/** An answer read as a flow, with its measure and the way back from a path to the answer. */
export type AnswerFlow = {
	/**
	 * The flow: a link a row of the answer, in its order, from a node to a node by key, its value
	 * a number, or a decimal's own digits as the answer gives them; each node named as the tile
	 * names it (`nodes`). A node's key is its raw cell as JSON, so give it a tone by its key or
	 * its name: `nodes.map((node) => node.label === "Kept" ? { ...node, tone: "good" } : node)`.
	 */
	data: { links: FlowData["links"]; nodes: FlowNode[] };
	/** How the values read, from their column (`measureOf`): a rate has no path to draw. */
	measure: Measure;
	/** The answer's row behind a path; none for a node, and for a path through an Other the chart made. */
	rowAt: RowAt;
};

/**
 * A node's key: its raw cell as JSON, the same in either field, so a stage is one node; a cell
 * that is no one thing (none, or a mark) is its own field's, so the first field's Other is not
 * the second's.
 */
const nodeKey = (cell: ResultCell, side: "from" | "to") =>
	cell === null || isMark(cell) ? pairKey(side, JSON.stringify(cell)) : JSON.stringify(cell);

/** How a flow names two rows of an answer for one of its paths. */
const PAIRS = {
	expected: "one row of the answer for each pair of nodes",
	first: (from: string, to: string) => `already goes from "${from}" to "${to}"`,
};

/**
 * A tile's answer read as a flow (`flowChart`): two fields to group by, where each path comes
 * from and where it goes, and one value. What is no answer, an answer of another shape, one with
 * two rows for one path, or a locale that is none, is refused with a `ChartInputError` that says
 * what it has.
 */
export function answerFlow({ answer, slots, ...format }: AnswerOf): AnswerFlow {
	checkRead(answer, format);
	const {
		fields,
		values: [value],
	} = shapeOf(answer, FLOW);
	refuseRepeats(answer, { fields, pairs: PAIRS, format });
	// Where a path goes is the second field's cell in its row; where it comes from is its point's.
	const to = fields.map((column) => answer.columns.indexOf(column))[1] ?? -1;
	const drawn = toSeries(answer, format, slots);
	const nodes = new Map<string, FlowNode>();
	const name = (key: string, label: string) => {
		if (!nodes.has(key)) nodes.set(key, { key, label });
		return key;
	};
	const read = cellsOf(drawn, drawn.series).map((cell) => ({
		link: {
			from: name(nodeKey(drawn.xAt(cell.i), "from"), cell.point.x),
			to: name(nodeKey(answer.rows[cell.row]?.[to] ?? null, "to"), cell.series.label),
			value: valueAt(answer, cell),
		},
		row: cell.row,
	}));
	const rows = new Map(read.map(({ link, row }) => [pairKey(link.from, link.to), row]));
	return {
		data: { links: read.map(({ link }) => link), nodes: [...nodes.values()] },
		measure: measureOf(value, format),
		rowAt: rowsBy(rows, "stop"),
	};
}
