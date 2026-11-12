import type { Cell, ResultColumn, TileAnswer, Widget } from "@derive-dashboards/core";
import type { ReactNode } from "react";
import { formatCell } from "../format";

export type TileRendererProps = { answer: TileAnswer; widget: Widget; locale?: string };
/** Draws one tile's answer. Register more by widget kind on the provider. */
export type TileRenderer = (props: TileRendererProps) => ReactNode;

const isMeasure = (column: ResultColumn) => column.as.startsWith("m") || column.as.startsWith("c");

/** The first value column of the first row, large; with a grouped answer, the total if there is one. */
export function NumberTile({ answer, locale }: TileRendererProps) {
	const index = answer.columns.findIndex(isMeasure);
	const row = answer.totals?.[0] ?? answer.rows[0];
	const column = answer.columns[index];
	const offset =
		answer.totals === undefined ? 0 : answer.columns.length - (answer.totals[0]?.length ?? 0);
	const cell = row?.[index - offset] ?? null;
	return (
		<div className="dd-number">
			<span className="dd-number-value">{formatCell(cell, column, locale)}</span>
		</div>
	);
}

type RowProps = {
	cells: readonly Cell[];
	columns: readonly ResultColumn[];
	label?: string;
	locale?: string;
};

/** One table row. Other and total rows have no dimension cells; their label spans those columns. */
function Row({ cells, columns, label, locale }: RowProps) {
	const shown = columns.slice(columns.length - cells.length);
	const span = columns.length - cells.length;
	return (
		<tr className={label === undefined ? undefined : "dd-table-summary"}>
			{label === undefined || span === 0 ? null : (
				<th scope="row" colSpan={span}>
					{label}
				</th>
			)}
			{cells.map((cell, i) => (
				<td key={shown[i]?.as ?? i} data-numeric={shown[i] !== undefined && isMeasure(shown[i])}>
					{cell === null && shown[i] !== undefined && !isMeasure(shown[i])
						? "None"
						: formatCell(cell, shown[i], locale)}
				</td>
			))}
		</tr>
	);
}

/** A row's group key: its bucket and dimension cells, unique within one answer. */
const keyOf = (cells: readonly Cell[], width: number) => JSON.stringify(cells.slice(0, width));

/** Every row and column, with Other and the total under them. */
export function TableTile({ answer, locale }: TileRendererProps) {
	const { columns } = answer;
	const more = locale === undefined ? {} : { locale };
	const keys = columns.filter((c) => !isMeasure(c)).length;
	const buckets = columns.filter((c) => c.as === "t").length;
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
					<Row key={keyOf(cells, keys)} cells={cells} columns={columns} {...more} />
				))}
				{(answer.other ?? []).map((cells) => (
					<Row
						key={`other ${keyOf(cells, buckets)}`}
						cells={cells}
						columns={columns}
						label="Other"
						{...more}
					/>
				))}
				{(answer.totals ?? []).map((cells) => (
					<Row
						key={`total ${keyOf(cells, buckets)}`}
						cells={cells}
						columns={columns}
						label="Total"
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
