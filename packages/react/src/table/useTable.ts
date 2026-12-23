import { type ColumnSetting, type ColumnSettings, placedColumns } from "@derive-to/dashboards-core";
import { useMemo, useState } from "react";
import type { OwnReady, Ready, SortBy, TileColumn, TileRow } from "../kinds/types";
import { isTotal } from "../renderers/table-scale";
import { orderOf } from "../renderers/table-sort";
import { type ColumnEdit, type ColumnsUpdate, columnEdit } from "./edit";

/** A column as the table shows it: named, and sized, as it is set. */
export type TableColumn = TileColumn & { width?: number };

/** Rows and how a widget sets their columns, ready to draw however the host draws a table. */
export type Table = {
	/** The columns in sight, in their order. */
	columns: readonly TableColumn[];
	/** Rows in the order asked for, each value written as its column is set. */
	rows: readonly TileRow[];
	total?: TileRow | undefined;
	count?: number | undefined;
	more?: (() => void) | undefined;
	sorted: SortBy | undefined;
	/** Orders every row: where they are not all here, whoever reads them is asked. */
	sort: (by?: SortBy) => void;
	/** Changes its columns (`ColumnMenu`); none where the table is only read. */
	edit?: ColumnEdit | undefined;
};

/** A row that writes its values as their columns are set. */
const writing = (row: TileRow, settings: ReadonlyMap<string, ColumnSetting>): TileRow => ({
	...row,
	text: (id, as) => row.text(id, as ?? settings.get(id)),
});

/** The rows here in an order, worked out here: Other after the rest, a row with no value last. */
function sortedHere(
	data: Ready | OwnReady,
	by: SortBy | undefined,
	locale?: string,
): readonly TileRow[] {
	if (by === undefined || data.sort !== undefined) return data.rows;
	const { answer, columns } = data;
	const id = answer.columns[columns.findIndex((column) => column.id === by.id)]?.id;
	const sort = id === undefined ? undefined : { id, way: by.way };
	const isRow = (place: number) => !isTotal(answer.rows[place] ?? []);
	const places = answer.rows.map((_, place) => place).filter((place) => isRow(place));
	const rows = new Map(places.map((place, i) => [place, data.rows[i]]));
	return orderOf(answer.rows, answer.columns, { sort, locale }).flatMap((place) => {
		const row = rows.get(place);
		return row === undefined ? [] : [row];
	});
}

/**
 * Turns a tile's rows and its column settings into a table to draw: which columns are in sight,
 * in what order, called what and how wide, each value written as its column is set, and the rows
 * in the order asked for. Given `editing` (a tile's own), it also has the steps `ColumnMenu`
 * offers. It draws nothing: the markup is the host's.
 */
export function useTable(
	data: Ready | OwnReady,
	how: ColumnSettings & {
		editing?: { update: ColumnsUpdate } | undefined;
		locale?: string | undefined;
	} = {},
): Table {
	const { columnSettings: set, columnOrder, editing, locale } = how;
	const [own, setOwn] = useState<SortBy>();
	const settings = useMemo<ColumnSettings>(
		() => ({
			...(set === undefined ? {} : { columnSettings: set }),
			...(columnOrder === undefined ? {} : { columnOrder }),
		}),
		[set, columnOrder],
	);
	const sorted = data.sort === undefined ? own : data.sorted;
	const columns = useMemo(
		() =>
			placedColumns(data.columns, settings).flatMap(({ column, setting }): TableColumn[] => {
				const { hidden, label, width } = setting;
				if (hidden === true) return [];
				const named = label === undefined || label === "" ? column : { ...column, label };
				return [width === undefined ? named : { ...named, width }];
			}),
		[data.columns, settings],
	);
	const byColumn = useMemo(
		() => new Map(Object.entries(settings.columnSettings ?? {})),
		[settings],
	);
	const rows = useMemo(
		() => sortedHere(data, sorted, locale).map((row) => writing(row, byColumn)),
		[data, sorted, locale, byColumn],
	);
	const edit = useMemo(
		() =>
			editing === undefined
				? undefined
				: columnEdit({ columns: data.columns, settings, update: editing.update }),
		[editing, data.columns, settings],
	);
	return {
		columns,
		rows,
		total: data.total === undefined ? undefined : writing(data.total, byColumn),
		count: data.count,
		more: data.more,
		sorted,
		sort: data.sort ?? setOwn,
		edit,
	};
}
