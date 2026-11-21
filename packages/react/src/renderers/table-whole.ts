import {
	displayOf,
	isMark,
	type ResultCell,
	type ResultColumn,
	type TileAnswer,
	type Widget,
} from "@derive-to/dashboards-core";
import { isValue } from "../columns";
import { formatCell } from "../format";
import { digitsOf, takesWhole, wholeDigits, wholeText } from "../headline";
import type { CellFormat } from "../messages";

// Which of a table's value columns are written in whole units, as a headline is. The cents of
// $821,015.54 are noise beside $326,403.17, and a total of $1,491,463.97 under a headline of
// $1,491,464 reads as two numbers. A column is whole only when every amount in it is large (a
// thousand or more, or nothing), so no small amount loses its cents and no column is ragged.
// `display.full` writes every column in full.

const NONE: ReadonlySet<string> = new Set();

/** Whether a cell holds no amount to weigh: no value, a fold's mark, or nothing at all (0). */
const weighsNothing = (cell: ResultCell, column: ResultColumn) =>
	cell === null || isMark(cell) || Number(digitsOf(cell, column) ?? Number.NaN) === 0;

/** Whether every amount in a column is large, and there is one: read as digits, no number is formatted. */
function allLarge(rows: TileAnswer["rows"], at: number, column: ResultColumn): boolean {
	let some = false;
	for (const row of rows) {
		const cell = row[at] ?? null;
		if (weighsNothing(cell, column)) continue;
		if (wholeDigits(cell, column) === undefined) return false;
		some = true;
	}
	return some;
}

/** The ids of the value columns a table writes in whole units. */
export function wholeColumns(asked: {
	answer: Pick<TileAnswer, "columns" | "rows">;
	widget: Pick<Widget, "display">;
	locale: string | undefined;
}): ReadonlySet<string> {
	if (displayOf("table", asked.widget.display).full === true) return NONE;
	const { columns, rows } = asked.answer;
	const whole = columns.flatMap((column, at) =>
		isValue(column) && takesWhole(column, asked.locale) && allLarge(rows, at, column)
			? [column.id]
			: [],
	);
	return whole.length === 0 ? NONE : new Set(whole);
}

/** How a table's cell is written, with what its column and locale ask. */
export type Written = { whole: ReadonlySet<string>; format: CellFormat };

/** A value cell as its table writes it: in whole units in a column that is, else as any cell. */
export function valueText(cell: ResultCell, column: ResultColumn, at: Written): string {
	const whole = at.whole.has(column.id) ? wholeText(cell, column, at.format) : null;
	return whole ?? formatCell(cell, column, at.format);
}
