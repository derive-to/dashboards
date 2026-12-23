import type { ResultColumn, Widget } from "@derive-to/dashboards-core";
import { isNumeric } from "../columns";
import type { TileColumn } from "../kinds/types";
import { lazyPart } from "../lazy";
import type { Messages } from "../messages";
import { sized } from "./table-columns";
import { nextSort, type Sort } from "./table-sort";

// A table's header row: each column's name, which sorts its column for the viewer.

/** What headings edit, on a dashboard being edited: every column by the name its query gives it. */
export type HeadingEdits = { columns: readonly TileColumn[]; widget: Widget };

// Only an editor downloads what a heading can do; its name stands in until that has come.
const QueryColumn = lazyPart(
	async () => (await import("../table/QueryColumn")).QueryColumn,
	({ column }: HeadingEdits & { column: TileColumn }) => column.label,
);

/** A column's name past this many characters breaks over lines; a shorter one keeps to one. */
const LONG_NAME = 16;

type HeadProps = {
	columns: readonly ResultColumn[];
	/** The places of the columns in sight, in their order. */
	places: readonly number[];
	widths: ReadonlyMap<string, number>;
	edits: HeadingEdits | undefined;
	sort: Sort | undefined;
	/** Sorts by a column; none when the table's rows cannot be sorted. */
	onSort: ((sort: Sort | undefined) => void) | undefined;
	/** Whether the table is drawn as cards: the header is then out of sight, kept for a screen reader, with nothing in it to click. */
	cards: boolean;
	messages: Messages;
	/** The places of the whole and the part one bar draws (`display.parts`): each is keyed by the bar's colour for it. */
	parts?: { whole: number; part: number } | undefined;
};

/** Which of a bar's two colours a column is drawn in, when it is the whole or the part of `display.parts`. */
const keyOf = (parts: HeadProps["parts"], at: number) => {
	if (parts?.whole === at) return "whole";
	return parts?.part === at ? "part" : undefined;
};

/** A column's name as a button that sorts by it, with an arrow for the eye: `aria-sort` says the way to a screen reader. */
function SortButton({ column, sort, onSort, messages }: HeadProps & { column: ResultColumn }) {
	return (
		<button
			type="button"
			className="dd-table-sort"
			title={messages.sortBy(column.label)}
			onClick={() => {
				onSort?.(nextSort(sort, column));
			}}
		>
			{column.label}
			<span className="dd-table-sort-mark" aria-hidden="true" />
		</button>
	);
}

/** What a heading holds: what can be done to its column while editing, else its name, which sorts by it. */
function Heading(props: HeadProps & { column: ResultColumn; at: number }) {
	const { column, at, edits, cards, onSort } = props;
	const edited = edits?.columns[at];
	if (cards) return column.label;
	if (edits !== undefined && edited !== undefined)
		return <QueryColumn {...edits} column={{ ...edited, label: column.label }} />;
	return onSort === undefined ? column.label : <SortButton {...props} />;
}

/** The header row: each column's name, as a button that sorts by it when the rows can be sorted. */
export function Head(props: HeadProps) {
	const { columns, places, widths, sort, cards } = props;
	const sorts = props.onSort !== undefined && !cards;
	return (
		<thead role={cards ? "rowgroup" : undefined}>
			<tr role={cards ? "row" : undefined}>
				{places.map((at) => {
					const column = columns[at];
					if (column === undefined) return null;
					// Only the column sorted says so: a "not sorted" on every other header is noise to a screen reader.
					const way = sorts && sort?.id === column.id ? sort.way : undefined;
					return (
						<th
							key={column.id}
							scope="col"
							role={cards ? "columnheader" : undefined}
							data-numeric={isNumeric(column)}
							data-long={column.label.length > LONG_NAME ? "true" : undefined}
							data-key={keyOf(props.parts, at)}
							aria-sort={way}
							{...(cards ? {} : sized(widths.get(column.id)))}
						>
							<Heading {...props} column={column} at={at} />
						</th>
					);
				})}
			</tr>
		</thead>
	);
}
