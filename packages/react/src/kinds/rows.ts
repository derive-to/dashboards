import {
	entryAliases,
	isMark,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type StoredQuery,
	type TileAnswer,
	type WrittenAs,
	wholeAnswer,
} from "@derive-to/dashboards-core";
import type { KeyboardEvent, MouseEvent } from "react";
import { groupName } from "../bucket-name";
import { isNumeric, isValue } from "../columns";
import type { DrillMarkProps, TileDrill } from "../drill/props";
import { formatCell, isTotal, plotValue } from "../format";
import type { CellFormat, Messages } from "../messages";
import type {
	ColumnType,
	OwnAnswer,
	OwnReady,
	OwnRows,
	Ready,
	TileColumn,
	TileRow,
	Value,
} from "./types";

// An answer as the rows a kind's Tile reads: by the ids the widget's query gives its entries,
// each value as it is and as the library writes it. Rows a tile reads itself are made an answer
// first, so both are read, written, sorted and saved to a file by the same code.

type Format = CellFormat & { messages: Messages };

const NUMBERS: ReadonlySet<string> = new Set(["int", "decimal", "float", "number"]);

/** What a column of an answer holds. */
function typeOf(column: ResultColumn): ColumnType {
	if (column.format === "duration") return "duration";
	if (NUMBERS.has(column.type)) return "number";
	if (column.type === "boolean") return "yes-no";
	return column.type === "time" || roleOf(column) === "time" ? "time" : "text";
}

/** A cell as a value: a number as a number, a fold (Other, a total) as nothing. */
function valueIn(cell: ResultCell, column: ResultColumn): Value {
	if (cell === null || isMark(cell)) return null;
	if (typeof cell === "object" || isNumeric(column)) return plotValue(cell);
	return cell;
}

const written = (answer: OwnAnswer, cell: ResultCell, column: ResultColumn, format: Format) =>
	isValue(column) ? formatCell(cell, column, format) : groupName(answer, { cell, column }, format);

/** How numbers are written, of a setting that may say more than that. */
export const writtenAs = ({ places, durationUnit }: WrittenAs = {}): WrittenAs => ({
	...(places === undefined ? {} : { places }),
	...(durationUnit === undefined ? {} : { durationUnit }),
});

/** The ids of an answer's columns as the widget's query names them. */
export function namesOf(
	answer: Pick<TileAnswer, "columns">,
	query: StoredQuery | undefined,
): readonly string[] {
	const names = new Map<string, string>(
		query === undefined ? [] : [...entryAliases(query)].map(([id, alias]) => [alias, id]),
	);
	return answer.columns.map((column) => names.get(column.id) ?? column.id);
}

/** What makes one element of a tile's own row open it. */
function opens(open: () => void, label: string): DrillMarkProps {
	return {
		role: "button",
		tabIndex: -1,
		"aria-label": label,
		"data-drill": "",
		"data-roving": "",
		onClick: (event: MouseEvent) => {
			event.stopPropagation();
			open();
		},
		onKeyDown: (event: KeyboardEvent) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			event.stopPropagation();
			open();
		},
	};
}

type Source = {
	answer: OwnAnswer;
	/** The answer's columns, by the ids a tile names them by. */
	names: readonly string[];
	format: Format;
	drill?: TileDrill | undefined;
	/** What a row the tile read itself is and opens, by its place. */
	own?: OwnRows["rows"] | undefined;
};

/** The row at a place of the answer; `opened`: the row a drill knows it by, where that is another's. */
function rowAt(
	source: Source,
	place: number,
	opened: Parameters<TileDrill["props"]>[0] = place,
): TileRow {
	const { answer, names, format, drill, own } = source;
	const cells = answer.rows[place] ?? [];
	const at = (id: string) => {
		const i = names.indexOf(id);
		const column = answer.columns[i];
		return column === undefined ? undefined : { column, cell: cells[i] ?? null };
	};
	const text = (id: string, as?: WrittenAs) => {
		const found = at(id);
		if (found === undefined) return "";
		return written(answer, found.cell, { ...found.column, ...writtenAs(as) }, format);
	};
	return {
		id: own?.[place]?.id ?? String(place),
		value: (id) => {
			const found = at(id);
			return found === undefined ? null : valueIn(found.cell, found.column);
		},
		text: (id, as) => text(id, as),
		mark: (id) => {
			const open = own?.[place]?.open;
			if (open !== undefined) return opens(open, text(id ?? names[0] ?? ""));
			return drill?.props(opened, id === undefined ? undefined : at(id)?.column.id);
		},
	};
}

export function columnsOf(
	answer: Pick<TileAnswer, "columns">,
	names: readonly string[],
): TileColumn[] {
	return answer.columns.map((column, i) => ({
		id: names[i] ?? column.id,
		label: column.label,
		type: typeOf(column),
		part: isValue(column) ? "measure" : "group",
		sortable: true,
	}));
}

/**
 * The total of rows that are time buckets alone: no row of the answer folds them, and its whole
 * (`time.whole`) is one row over the range. None where the query asks for no total.
 */
function totalOfBuckets(source: Source, query: StoredQuery | undefined): TileRow | undefined {
	const whole = query?.total === true ? wholeAnswer(source.answer) : undefined;
	const row = whole?.rows[0];
	if (whole === undefined || row === undefined || !whole.columns.every(isValue)) return undefined;
	const names = whole.columns.map(
		({ id }) => source.names[source.answer.columns.findIndex((column) => column.id === id)] ?? id,
	);
	return rowAt({ ...source, answer: { ...source.answer, ...whole }, names }, 0, row);
}

/** A query's answer as a kind's Tile reads it. */
export function readyFrom(
	answer: TileAnswer,
	at: { query: StoredQuery | undefined; format: Format; drill?: TileDrill | undefined },
): Ready {
	const names = namesOf(answer, at.query);
	const source = { answer, names, format: at.format, drill: at.drill };
	const places = answer.rows.map((_, place) => place);
	const isWhole = (place: number) => (answer.rows[place] ?? []).some((cell) => isTotal(cell));
	// Of several groups, each has rows that total the ones after it: the total folds them all.
	const folded = places.find(
		(place) =>
			isWhole(place) &&
			answer.columns.every((column, i) => isValue(column) || isTotal(answer.rows[place]?.[i])),
	);
	const total = folded === undefined ? totalOfBuckets(source, at.query) : rowAt(source, folded);
	return {
		state: "ready",
		columns: columnsOf(answer, names),
		rows: places.filter((place) => !isWhole(place)).map((place) => rowAt(source, place)),
		...(total === undefined ? {} : { total }),
		answer,
		...(at.query === undefined ? {} : { query: at.query }),
	};
}

const RESULT_TYPE: Readonly<Record<ColumnType, ResultColumn["type"]>> = {
	text: "string",
	number: "float",
	duration: "float",
	time: "time",
	"yes-no": "boolean",
};

/** Whether a column a tile reads itself is a measure: it says so, or it holds numbers. */
const measures = (column: OwnRows["columns"][number]) =>
	(column.part ??
		(column.type === "number" || column.type === "duration" ? "measure" : "group")) === "measure";

/** Rows a tile read itself, as an answer: what no query asked has no receipt to show. */
export function answerFrom(own: OwnRows, widgetId: string): OwnAnswer {
	const columns = own.columns.map(
		(column): ResultColumn => ({
			id: column.id,
			role: measures(column) ? "measure" : "dimension",
			label: column.label,
			type: RESULT_TYPE[column.type],
			...(column.type === "duration" ? { format: "duration" } : {}),
		}),
	);
	const rows = own.rows.map((row) => own.columns.map((column) => row.cells[column.id] ?? null));
	const status = own.count !== undefined && own.count > rows.length ? "truncated" : "complete";
	return { widgetId, columns, rows, status };
}

/** A tile's own rows as its Tile reads them. */
export function readyOwn(own: OwnRows, at: { widgetId: string; format: Format }): OwnReady {
	const answer = answerFrom(own, at.widgetId);
	const names = own.columns.map((column) => column.id);
	const source = { answer, names, format: at.format, own: own.rows };
	const canSort = new Map(own.columns.map((column) => [column.id, column.sortable === true]));
	return {
		state: "ready",
		// The view's own order holds: only an answer's groups stand before the measures of them.
		columns: columnsOf(answer, names).map(({ part: _part, ...column }, i) => {
			const part = own.columns[i]?.part;
			const sortable = canSort.get(column.id) === true;
			return { ...column, sortable, ...(part === undefined ? {} : { part }) };
		}),
		rows: own.rows.map((_, place) => rowAt(source, place)),
		...(own.count === undefined ? {} : { count: own.count }),
		...(own.more === undefined ? {} : { more: own.more }),
		answer,
	};
}
