import { displayOf } from "@derive-to/dashboards-core";
import { useMemo, useState } from "react";
import type { TileRendererProps } from "./props";
import { nameCut, useFit } from "./table-fit";
import { Head } from "./table-head";
import { drawnOf, measuredOf } from "./table-measure";
import { Row } from "./table-row";
import { isTotal } from "./table-scale";
import { orderOf, type Sort, sortable } from "./table-sort";

// The table tile: every row and column of an answer, the groups first, then Other and the total
// under them. A header sorts its column for the viewer; a widget may ask for bars or shading in
// its value columns (`display.bars`, `display.heat`) and for closer rows (`display.compact`).
// Where its columns do not fit its tile, each row is drawn as a card in a narrow tile, and the
// table scrolls sideways under its first column in a wider one.

type MoreProps = { shown: number; of: number; onMore: () => void; tile: TileRendererProps };

/** Under a long table that draws its first rows only: the button that draws the rest. Nothing under a table drawn whole. */
function More({ shown, of, onMore, tile }: MoreProps) {
	if (shown >= of) return null;
	return (
		<button type="button" className="dd-table-more" onClick={onMore}>
			{tile.messages.showAllRows(of.toLocaleString(tile.locale))}
		</button>
	);
}

/**
 * The rows a table draws, in a viewer's order, and what its value columns are measured against:
 * each worked out once for an answer and a sort, not on every draw.
 */
function useRows({ answer, widget, locale, messages }: TileRendererProps, sort: Sort | undefined) {
	const { columns, rows } = answer;
	const [whole, setWhole] = useState(false);
	const measured = useMemo(
		() => measuredOf({ answer, widget, locale, messages }),
		[answer, widget, locale, messages],
	);
	const order = useMemo(
		() => orderOf(rows, columns, { sort, locale }),
		[rows, columns, sort, locale],
	);
	const drawAll = () => {
		setWhole(true);
	};
	return { measured, order, drawn: drawnOf(order, rows, whole), drawAll };
}

/** Every row and column: the groups, then Other and the total under them. */
export function TableTile(props: TileRendererProps) {
	const { columns, rows } = props.answer;
	const [sort, setSort] = useState<Sort>();
	const [table, fit] = useFit(props.answer);
	const cards = fit === "cards";
	const { measured, order, drawn, drawAll } = useRows(props, sort);
	const compact = displayOf("table", props.widget.display).compact === true;
	const onSort = sortable(rows) ? setSort : undefined;
	return (
		<>
			<table
				ref={table}
				className="dd-table"
				data-density={compact ? "compact" : undefined}
				data-layout={fit === "columns" ? undefined : fit}
				role={cards ? "table" : undefined}
				onPointerOver={nameCut}
			>
				<Head
					columns={columns}
					sort={sort}
					onSort={onSort}
					cards={cards}
					messages={props.messages}
				/>
				<tbody role={cards ? "rowgroup" : undefined}>
					{drawn.map((place, i) => (
						<Row
							key={place}
							cells={rows[place] ?? []}
							columns={columns}
							at={{ format: props, measured, place, cards }}
							ruled={isTotal(rows[drawn[i + 1] ?? -1] ?? [])}
							drill={props.drill}
						/>
					))}
				</tbody>
			</table>
			<More shown={drawn.length} of={order.length} onMore={drawAll} tile={props} />
		</>
	);
}
