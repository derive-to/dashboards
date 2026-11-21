import { displayOf } from "@derive-to/dashboards-core";
import { useMemo, useState } from "react";
import { holdsRows, MoreRows, useRowLimit } from "./more-rows";
import { fitted, type TileRendererProps } from "./props";
import { nameCut, useFit } from "./table-fit";
import { Head } from "./table-head";
import { drawnOf, measuredOf } from "./table-measure";
import { Row, useComparisons } from "./table-row";
import { isSummary, isTotal } from "./table-scale";
import { orderOf, type Sort, sortable } from "./table-sort";

// The table tile: every row and column of an answer, the groups first, then Other and the total
// under them. A header sorts its column for the viewer; a widget may ask for bars or shading in
// its value columns (`display.bars`, `display.heat`) and for closer rows (`display.compact`).
// Where its columns do not fit its tile, each row is drawn as a card in a narrow tile, and the
// table scrolls sideways under its first column in a wider one.

/**
 * The rows a table draws, in a viewer's order, and what its value columns are measured against:
 * each worked out once for an answer, a sort and the rows drawn, not on every draw. A long
 * table draws its first rows, and more with each press of its button.
 */
function useRows(tile: TileRendererProps, sort: Sort | undefined) {
	const { answer, widget, locale, messages } = tile;
	const { columns, rows } = answer;
	const { limit, first, drawMore, drawFirst } = useRowLimit(answer, tile.fit);
	const order = useMemo(
		() => orderOf(rows, columns, { sort, locale }),
		[rows, columns, sort, locale],
	);
	const drawn = useMemo(() => drawnOf(order, rows, limit, columns), [order, rows, limit, columns]);
	// A table drawn whole writes every value once, whatever its order; a long one only the rows drawn.
	const written = drawn.length < rows.length ? drawn : undefined;
	const measured = useMemo(
		() => measuredOf({ answer, widget, locale, messages, drawn: written }),
		[answer, widget, locale, messages, written],
	);
	// The rows a reader counts: Other and a total are not among them, drawn or not.
	const plain = useMemo(() => rows.filter((cells) => !isSummary(cells)).length, [rows]);
	const shown = useMemo(
		() => drawn.filter((place) => !isSummary(rows[place] ?? [])).length,
		[drawn, rows],
	);
	const more = { hidden: plain - shown, of: plain, first, onMore: drawMore, onFirst: drawFirst };
	return { measured, drawn, shown, more };
}

/** Every row and column: the groups, then Other and the total under them. */
export function TableTile(props: TileRendererProps) {
	const { columns, rows } = props.answer;
	const [sort, setSort] = useState<Sort>();
	const [table, fit] = useFit(props.answer);
	const cards = fit === "cards";
	const { measured, drawn, shown, more } = useRows(props, sort);
	const { compact, comparisons } = displayOf("table", props.widget.display);
	const comparison = useComparisons(columns, comparisons, props.drill, props);
	const row = (place: number, i: number) => (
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
	);
	return (
		<>
			<table
				ref={table}
				className="dd-table"
				data-density={compact === true ? "compact" : undefined}
				data-layout={fit === "columns" ? undefined : fit}
				{...fitted(props.fit)}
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
					{drawn.slice(0, shown).map((place, i) => row(place, i))}
					{/* Where the rows not drawn would be: over Other and the total, which count them
					    too, so what is read down the table adds up. */}
					{holdsRows(more) ? (
						<tr className="dd-table-more-row" role={cards ? "row" : undefined}>
							<td colSpan={columns.length} role={cards ? "cell" : undefined}>
								<MoreRows
									{...more}
									rows={table}
									row="tbody > tr"
									tile={props}
									className="dd-table-more"
								/>
							</td>
						</tr>
					) : null}
					{drawn.slice(shown).map((place, i) => row(place, shown + i))}
				</tbody>
			</table>
		</>
	);
}
