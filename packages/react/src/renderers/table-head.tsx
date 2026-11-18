import type { ResultColumn } from "@derive-to/dashboards-core";
import { isValue } from "../columns";
import type { Messages } from "../messages";
import { nextSort, type Sort } from "./table-sort";

// A table's header row: each column's name, which sorts its column for the viewer.

type HeadProps = {
	columns: readonly ResultColumn[];
	sort: Sort | undefined;
	/** Sorts by a column; none when the table's rows cannot be sorted. */
	onSort: ((sort: Sort | undefined) => void) | undefined;
	/** Whether the table is drawn as cards: the header is then out of sight, kept for a screen reader, with nothing in it to click. */
	cards: boolean;
	messages: Messages;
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

/** The header row: each column's name, as a button that sorts by it when the rows can be sorted. */
export function Head(props: HeadProps) {
	const { columns, sort, cards } = props;
	const sorts = props.onSort !== undefined && !cards;
	return (
		<thead role={cards ? "rowgroup" : undefined}>
			<tr role={cards ? "row" : undefined}>
				{columns.map((column) => {
					const way = sort?.id === column.id ? sort.way : "none";
					return (
						<th
							key={column.id}
							scope="col"
							role={cards ? "columnheader" : undefined}
							data-numeric={isValue(column)}
							aria-sort={sorts ? way : undefined}
						>
							{sorts ? <SortButton {...props} column={column} /> : column.label}
						</th>
					);
				})}
			</tr>
		</thead>
	);
}
