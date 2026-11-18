import { displayOf, isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { useState } from "react";
import type { TileDrill } from "../drill/props";
import { formatCell } from "../format";
import type { Messages } from "../messages";
import type { TileRendererProps } from "./props";
import { Cell, type CellAt, type Measured } from "./table-cells";
import { isSummary, isTotal, isValue, rangeOf, scaleOf } from "./table-scale";
import { nextSort, type Sort, sortable, sortRows } from "./table-sort";

// The table tile: every row and column of an answer, the groups first, then Other and the total
// under them. A header sorts its column for the viewer; a widget may ask for bars or shading in
// its value columns (`display.bars`, `display.heat`) and for closer rows (`display.compact`).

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

type RowProps = {
	cells: readonly ResultCell[];
	columns: readonly ResultColumn[];
	at: Pick<CellAt, "format" | "measured">;
	drill?: TileDrill | undefined;
};

/** Which fold a row is, for its look: a total, the rest as Other, or neither. */
const markOf = (cells: readonly ResultCell[]) => {
	if (isTotal(cells)) return "all";
	return isSummary(cells) ? "other" : undefined;
};

/** One table row. A row that folds dimensions is a summary, labelled where it folds them. */
function Row({ cells, columns, at, drill }: RowProps) {
	const mark = markOf(cells);
	// One line: the row is the mark. Several: each value cell drills its own line.
	const whole = drill?.props(cells);
	const cellMarks = (column: ResultColumn | undefined) =>
		whole === undefined && column !== undefined && isValue(column)
			? drill?.props(cells, column.id)
			: undefined;
	const cellAt = { ...at, total: mark === "all", other: mark === "other" };
	return (
		<tr className={mark === undefined ? undefined : "dd-table-summary"} data-mark={mark} {...whole}>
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
					/>
				);
			})}
		</tr>
	);
}

type HeadProps = {
	columns: readonly ResultColumn[];
	sort: Sort | undefined;
	/** Sorts by a column; none when the table's rows cannot be sorted. */
	onSort: ((sort: Sort | undefined) => void) | undefined;
	messages: Messages;
};

/** The header row: each column's name, as a button that sorts by it when the rows can be sorted. */
function Head({ columns, sort, onSort, messages }: HeadProps) {
	return (
		<thead>
			<tr>
				{columns.map((column) => {
					const way = sort?.id === column.id ? sort.way : "none";
					return (
						<th
							key={column.id}
							scope="col"
							data-numeric={isValue(column)}
							aria-sort={onSort === undefined ? undefined : way}
						>
							{onSort === undefined ? (
								column.label
							) : (
								<button
									type="button"
									className="dd-table-sort"
									title={messages.sortBy(column.label)}
									onClick={() => {
										onSort(nextSort(sort, column));
									}}
								>
									{column.label}
								</button>
							)}
						</th>
					);
				})}
			</tr>
		</thead>
	);
}

/** The value columns a widget draws beyond their numbers: what each is measured against, and the room its numbers keep. */
function measuredOf(props: TileRendererProps): ReadonlyMap<string, Measured> {
	const display = displayOf("table", props.widget.display);
	const bars = new Set(display.bars ?? []);
	const heat = new Set(display.heat ?? []);
	const { columns, rows } = props.answer;
	return new Map(
		columns.flatMap((column, at): [string, Measured][] => {
			const [bar, shaded] = [bars.has(column.id), heat.has(column.id)];
			if (!isValue(column) || !(bar || shaded)) return [];
			const chars = rows.reduce(
				(most, cells) => Math.max(most, formatCell(cells[at] ?? null, column, props).length),
				0,
			);
			const range = shaded ? rangeOf(rows, at) : undefined;
			return [[column.id, { scale: scaleOf(rows, at, column), chars, bar, heat: range }]];
		}),
	);
}

/** Every row and column: the groups, then Other and the total under them. */
export function TableTile(props: TileRendererProps) {
	const { answer, widget, locale } = props;
	const { columns } = answer;
	const [sort, setSort] = useState<Sort>();
	const keys = columns.filter((c) => !isValue(c)).length;
	const at = { format: props, measured: measuredOf(props) };
	const rows = sortRows(answer.rows, columns, { sort, locale });
	const compact = displayOf("table", widget.display).compact === true;
	return (
		<table className="dd-table" data-density={compact ? "compact" : undefined}>
			<Head
				columns={columns}
				sort={sort}
				onSort={sortable(answer.rows) ? setSort : undefined}
				messages={props.messages}
			/>
			<tbody>
				{rows.map((cells) => (
					<Row
						key={JSON.stringify(cells.slice(0, keys))}
						cells={cells}
						columns={columns}
						at={at}
						drill={props.drill}
					/>
				))}
			</tbody>
		</table>
	);
}
