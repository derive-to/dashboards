import {
	type ColumnSetting,
	displayOf,
	placedColumns,
	type ResultColumn,
	type TileAnswer,
	type Widget,
} from "@derive-to/dashboards-core";
import type { CSSProperties } from "react";
import { isValue } from "../columns";
import { namesOf, writtenAs } from "../kinds/rows";

// A table's columns as its widget sets them (`display.columnSettings`, `display.columnOrder`): their
// names, how their numbers are written, their widths, their order and which are out of sight.
// The rows stay the answer's own, read by place, so a click on one still finds what it opens.

export type ShownColumns = {
	/** The answer, its columns named and written as they are set. */
	answer: TileAnswer;
	/** The places of the columns in sight, in the order shown. */
	places: readonly number[];
	/** The widths set, by the column's id in the answer. */
	widths: ReadonlyMap<string, number>;
};

function named(column: ResultColumn, setting: ColumnSetting): ResultColumn {
	const { label } = setting;
	return {
		...column,
		...(label === undefined || label === "" ? {} : { label }),
		...(isValue(column) ? writtenAs(setting) : {}),
	};
}

export function shownColumns(answer: TileAnswer, widget: Partial<Widget>): ShownColumns {
	const { columnSettings: set, columnOrder } = displayOf("table", widget.display);
	if (set === undefined && columnOrder === undefined)
		return { answer, places: answer.columns.map((_, at) => at), widths: new Map() };
	const names = namesOf(answer, widget.queries?.["main"]);
	const placed = placedColumns(
		answer.columns.map((column, at) => ({
			id: names[at] ?? column.id,
			part: isValue(column) ? ("measure" as const) : ("group" as const),
			at,
		})),
		{
			...(set === undefined ? {} : { columnSettings: set }),
			...(columnOrder === undefined ? {} : { columnOrder }),
		},
	);
	const settings = new Map(placed.map(({ column, setting }) => [column.at, setting]));
	return {
		answer: {
			...answer,
			columns: answer.columns.map((column, at) => named(column, settings.get(at) ?? {})),
		},
		places: placed.flatMap(({ column, setting }) => (setting.hidden === true ? [] : [column.at])),
		widths: new Map(
			answer.columns.flatMap((column, at) => {
				const width = settings.get(at)?.width;
				return width === undefined ? [] : [[column.id, width]];
			}),
		),
	};
}

/** A table's answer as a file holds it: the columns in sight, in their order and by their names. */
export function answerAsShown(answer: TileAnswer, widget: Widget): TileAnswer {
	if (widget.kind !== "table") return answer;
	const shown = shownColumns(answer, widget);
	const inPlace = <T>(cells: readonly T[]): T[] =>
		shown.places.flatMap((at) => {
			const cell = cells[at];
			return cell === undefined ? [] : [cell];
		});
	return shown.answer === answer
		? answer
		: {
				...shown.answer,
				columns: inPlace(shown.answer.columns),
				rows: answer.rows.map((cells) => inPlace(cells)),
			};
}

/** What a column of a set width gives its cells. */
export function sized(width: number | undefined): { style?: CSSProperties; "data-sized"?: "" } {
	if (width === undefined) return {};
	return {
		"data-sized": "",
		style: { inlineSize: width, minInlineSize: width, maxInlineSize: width },
	};
}
