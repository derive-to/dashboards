import {
	type DisplayOf,
	isMark,
	type ResultCell,
	type ResultColumn,
	roleOf,
} from "@derive-to/dashboards-core";
import { memo } from "react";
import { isValue } from "../columns";
import type { TileDrill } from "../drill/props";
import { formatCell } from "../format";
import { Cell, type CellAt } from "./table-cells";
import { isSummary, isTotal } from "./table-scale";

// One row of a table: its cells, a run of marks that fold dimensions as one heading, and what
// a click on it opens.

/** Cells as table cells: a run of equal marks is one cell spanning its columns. */
function spans(cells: readonly ResultCell[]): { cell: ResultCell; at: number; span: number }[] {
	const out: { cell: ResultCell; at: number; span: number }[] = [];
	for (const [at, cell] of cells.entries()) {
		const last = out.at(-1);
		if (last !== undefined && isMark(cell) && isMark(last.cell) && last.cell.mark === cell.mark)
			last.span += 1;
		else out.push({ cell, at, span: 1 });
	}
	return out;
}

export type RowProps = Pick<CellAt, "format" | "measured" | "place" | "cards"> & {
	cells: readonly ResultCell[];
	columns: readonly ResultColumn[];
	/** Whether the total is the next row: this one's rule is then drawn in full. */
	ruled: boolean;
	comparisons?: DisplayOf<"table">["comparisons"];
	drill?: TileDrill | undefined;
};

/** Which fold a row is, for its look: a total, the rest as Other, or neither. */
const markOf = (cells: readonly ResultCell[]) => {
	if (isTotal(cells)) return "all";
	return isSummary(cells) ? "other" : undefined;
};

function groupName(value: ResultCell | undefined) {
	if (value === null || value === undefined || isMark(value)) return;
	return typeof value === "object" ? value.v : String(value);
}

function selectionName(props: RowProps) {
	return props.columns
		.flatMap((column, i) => {
			if (isValue(column)) return [];
			const value = props.cells[i] ?? null;
			return [
				value === null
					? props.format.messages.drillNone(column.label)
					: formatCell(value, column, props.format),
			];
		})
		.join(" · ");
}

function compareLabel(props: RowProps) {
	if (!props.comparisons || !props.drill?.compare || isSummary(props.cells)) return;
	const place = props.columns.findIndex((c) => roleOf(c) === "dimension");
	const name = groupName(props.cells[place]);
	if (name === undefined || !Object.hasOwn(props.comparisons, name)) return;
	const fields = props.comparisons[name];
	if (!fields) return;
	const [member, thenBy] = fields;
	const open = props.drill.compare(props.cells, {
		by: "comparison",
		member,
		...(thenBy !== undefined && { thenBy }),
	});
	return open && { open, place, label: selectionName(props) };
}

/** One table row. A row that folds dimensions is a summary, labelled where it folds them. */
function RowOf(props: RowProps) {
	const { cells, columns, ruled, drill, ...at } = props;
	const compare = compareLabel(props);
	const mark = markOf(cells);
	// One line: the row is the mark. Several: each value cell drills its own line.
	const whole = compare ? undefined : drill?.props(cells);
	const cellMarks = (column: ResultColumn | undefined) =>
		whole === undefined && column !== undefined && isValue(column)
			? drill?.props(cells, column.id)
			: undefined;
	const cellAt = { ...at, total: mark === "all", other: mark === "other" };
	return (
		<tr
			className={mark === undefined ? undefined : "dd-table-summary"}
			data-mark={mark}
			data-rule={ruled ? "full" : undefined}
			role={at.cards ? "row" : undefined}
			{...whole}
		>
			{spans(cells).map(({ cell, at: place, span }) => {
				const column = columns[place];
				return (
					<Cell
						key={column?.id ?? place}
						cell={cell}
						column={column}
						span={span}
						at={cellAt}
						marks={cellMarks(column)}
						compare={compare?.place === place ? compare : undefined}
					/>
				);
			})}
		</tr>
	);
}

/**
 * A row is drawn again only when something of its own changes. A sort moves rows and changes
 * none, so it draws none of them again: each takes what it is drawn with as it is, not in an
 * object made anew at every draw.
 */
export const Row = memo(RowOf);
