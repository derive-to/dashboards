import { displayOf } from "@derive-to/dashboards-core";
import { type RefObject, useMemo, useState } from "react";
import { formatCell } from "../format";
import type { TileRendererProps } from "./props";
import { nameCut, useFit } from "./table-fit";
import { Head } from "./table-head";
import { drawnOf, measuredOf, ROWS_DRAWN } from "./table-measure";
import { Row, useComparisons } from "./table-row";
import { isSummary, isTotal } from "./table-scale";
import { orderOf, type Sort, sortable } from "./table-sort";

// The table tile: every row and column of an answer, the groups first, then Other and the total
// under them. A header sorts its column for the viewer; a widget may ask for bars or shading in
// its value columns (`display.bars`, `display.heat`) and for closer rows (`display.compact`).
// Where its columns do not fit its tile, each row is drawn as a card in a narrow tile, and the
// table scrolls sideways under its first column in a wider one.

type MoreProps = {
	hidden: number;
	of: number;
	onMore: () => void;
	table: RefObject<HTMLTableElement | null>;
	tile: TileRendererProps;
};

/** Under a long table that draws its first rows only: the button that draws more. Nothing under a table drawn whole. */
function More({ hidden, of, onMore, table, tile }: MoreProps) {
	if (hidden <= 0) return null;
	const written = (count: number) => formatCell(count, { type: "int" }, tile);
	return (
		<button
			type="button"
			className="dd-table-more"
			onClick={() => {
				// Return focus to the table when the final page removes this button.
				if (hidden <= ROWS_DRAWN) table.current?.focus();
				onMore();
			}}
		>
			{tile.messages.showMoreRows(written(Math.min(hidden, ROWS_DRAWN)), written(of))}
		</button>
	);
}

/**
 * The rows a table draws, in a viewer's order, and what its value columns are measured against:
 * each worked out once for an answer, a sort and the rows drawn, not on every draw. A long
 * table draws its first rows, and more with each press of its button.
 */
function useRows({ answer, widget, locale, messages }: TileRendererProps, sort: Sort | undefined) {
	const { columns, rows } = answer;
	const [limit, setLimit] = useState(ROWS_DRAWN);
	// Another answer is drawn from its first rows again.
	const [seen, setSeen] = useState(answer);
	if (seen !== answer) {
		setSeen(answer);
		setLimit(ROWS_DRAWN);
	}
	const order = useMemo(
		() => orderOf(rows, columns, { sort, locale }),
		[rows, columns, sort, locale],
	);
	const drawn = useMemo(() => drawnOf(order, rows, limit), [order, rows, limit]);
	// A table drawn whole writes every value once, whatever its order; a long one only the rows drawn.
	const written = drawn.length < rows.length ? drawn : undefined;
	const measured = useMemo(
		() => measuredOf({ answer, widget, locale, messages, drawn: written }),
		[answer, widget, locale, messages, written],
	);
	const drawMore = () => {
		setLimit((now) => now + ROWS_DRAWN);
	};
	// The rows a reader counts: Other and a total are not among them.
	const plain = useMemo(() => rows.filter((cells) => !isSummary(cells)).length, [rows]);
	return { measured, drawn, drawMore, plain, hidden: order.length - drawn.length };
}

/** Every row and column: the groups, then Other and the total under them. */
export function TableTile(props: TileRendererProps) {
	const { columns, rows } = props.answer;
	const [sort, setSort] = useState<Sort>();
	const [table, fit] = useFit(props.answer);
	const cards = fit === "cards";
	const { measured, drawn, drawMore, plain, hidden } = useRows(props, sort);
	const { compact, comparisons } = displayOf("table", props.widget.display);
	const comparison = useComparisons(columns, comparisons, props.drill, props);
	return (
		<>
			<table
				ref={table}
				className="dd-table"
				data-density={compact === true ? "compact" : undefined}
				data-layout={fit === "columns" ? undefined : fit}
				role={cards ? "table" : undefined}
				tabIndex={-1}
				onPointerOver={nameCut}
			>
				<Head
					columns={columns}
					sort={sort}
					onSort={sortable(rows) ? setSort : undefined}
					cards={cards}
					messages={props.messages}
				/>
				<tbody role={cards ? "rowgroup" : undefined}>
					{drawn.map((place, i) => (
						<Row
							key={place}
							cells={rows[place] ?? []}
							columns={columns}
							format={props}
							time={props.answer.time}
							measured={measured}
							place={place}
							cards={cards}
							ruled={isTotal(rows[drawn[i + 1] ?? -1] ?? [])}
							drill={props.drill}
							comparison={comparison}
						/>
					))}
				</tbody>
			</table>
			<More hidden={hidden} of={plain} onMore={drawMore} table={table} tile={props} />
		</>
	);
}
