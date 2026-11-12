import {
	isMark,
	type ResultCell,
	type ResultColumn,
	type TileAnswer,
	type Widget,
} from "@derive-dashboards/core";
import type { ReactNode } from "react";
import { formatCell } from "../format";

export type TileRendererProps = { answer: TileAnswer; widget: Widget; locale?: string };
/** Draws one tile's answer. Register more by widget kind on the provider. */
export type TileRenderer = (props: TileRendererProps) => ReactNode;

const isMeasure = (column: ResultColumn) => column.as.startsWith("m") || column.as.startsWith("c");

const isAll = (cell: ResultCell) => isMark(cell) && cell.mark === "all";

/** The first value column, large: of the total row when there is one, else of the first row. */
export function NumberTile({ answer, locale }: TileRendererProps) {
	const index = answer.columns.findIndex(isMeasure);
	const row = answer.rows.find((cells) => cells.some((cell) => isAll(cell))) ?? answer.rows[0];
	const cell = row?.[index] ?? null;
	return (
		<div className="dd-number">
			<span className="dd-number-value">{formatCell(cell, answer.columns[index], locale)}</span>
		</div>
	);
}

type RowProps = { cells: readonly ResultCell[]; columns: readonly ResultColumn[]; locale?: string };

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

/** One table row. A row that folds dimensions is a summary, labelled where it folds them. */
function Row({ cells, columns, locale }: RowProps) {
	const summary = cells.some((cell) => isMark(cell));
	return (
		<tr className={summary ? "dd-table-summary" : undefined}>
			{spans(cells).map(({ cell, at, span }) => {
				const column = columns[at];
				const numeric = column !== undefined && isMeasure(column);
				if (isMark(cell))
					return (
						<th key={column?.as ?? at} scope="row" colSpan={span}>
							{formatCell(cell, column, locale)}
						</th>
					);
				return (
					<td key={column?.as ?? at} data-numeric={numeric}>
						{cell === null && column !== undefined && !numeric
							? "None"
							: formatCell(cell, column, locale)}
					</td>
				);
			})}
		</tr>
	);
}

/** Every row and column: the groups, then Other and the total under them. */
export function TableTile({ answer, locale }: TileRendererProps) {
	const { columns } = answer;
	const more = locale === undefined ? {} : { locale };
	const keys = columns.filter((c) => !isMeasure(c)).length;
	return (
		<table className="dd-table">
			<thead>
				<tr>
					{columns.map((c) => (
						<th key={c.as} scope="col" data-numeric={isMeasure(c)}>
							{c.label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{answer.rows.map((cells) => (
					<Row
						key={JSON.stringify(cells.slice(0, keys))}
						cells={cells}
						columns={columns}
						{...more}
					/>
				))}
			</tbody>
		</table>
	);
}

export const BUILTIN_RENDERERS: Record<string, TileRenderer> = {
	number: NumberTile,
	table: TableTile,
};
