import { displayOf, type TileAnswer } from "@derive-to/dashboards-core";
import { useContext, useMemo, useState } from "react";
import { TileEditingContext } from "../kinds/context";
import { columnsOf, namesOf } from "../kinds/rows";
import { holdsRows, MoreRows, useRowLimit } from "./more-rows";
import { fitted, type TileRendererProps } from "./props";
import { type ShownColumns, shownColumns } from "./table-columns";
import { nameCut, useFit } from "./table-fit";
import { Head, type HeadingEdits } from "./table-head";
import { drawnOf, measuredOf, partsOf } from "./table-measure";
import { TableNotes } from "./table-notes";
import { tableAnswer } from "./table-over";
import { Row, useComparisons } from "./table-row";
import { isSummary, isTotal } from "./table-scale";
import { orderOf, type Sort, sortable } from "./table-sort";
import { wholeColumns } from "./table-whole";

// The table tile: every row and column of an answer, the groups first, then Other and the total
// under them. A header sorts its column for the viewer; a widget may ask for bars or shading in
// its value columns (`display.bars`, `display.heat`), a dot against the total (`display.dots`),
// a part drawn inside its whole (`display.parts`), a small chart of a row's buckets
// (`display.trend`) and closer rows (`display.compact`).
// Where its columns do not fit its tile, each row is drawn as a card in a narrow tile, and the
// table scrolls sideways under its first column in a wider one.

/**
 * The rows a table draws, in a viewer's order, and what its value columns are measured against:
 * each worked out once for an answer, a sort and the rows drawn, not on every draw. A long
 * table draws its first rows, and more with each press of its button.
 */
function useRows(tile: Drawn, sort: Sort | undefined) {
	const { answer, widget, locale, percentPlaces, messages, over } = tile;
	const { columns, rows } = answer;
	const { limit, first, drawMore, drawFirst } = useRowLimit(answer, tile.fit);
	const order = useMemo(
		() => orderOf(rows, columns, { sort, locale }),
		[rows, columns, sort, locale],
	);
	const drawn = useMemo(() => drawnOf(order, rows, limit, columns), [order, rows, limit, columns]);
	// A table drawn whole writes every value once, whatever its order; a long one only the rows drawn.
	const written = drawn.length < rows.length ? drawn : undefined;
	// Which columns of amounts are large throughout, and so written in whole units.
	const whole = useMemo(() => wholeColumns({ answer, widget, locale }), [answer, widget, locale]);
	const measured = useMemo(
		() =>
			measuredOf({ answer, widget, locale, percentPlaces, messages, drawn: written, whole, over }),
		[answer, widget, locale, percentPlaces, messages, written, whole, over],
	);
	// The rows a reader counts: Other and a total are not among them, drawn or not.
	const plain = useMemo(() => rows.filter((cells) => !isSummary(cells)).length, [rows]);
	const shown = useMemo(
		() => drawn.filter((place) => !isSummary(rows[place] ?? [])).length,
		[drawn, rows],
	);
	// Where the rows not drawn would be: after the last row drawn, over the folds that count
	// them too (its group's total, Other, the grand total), wherever a table keeps its folds.
	const until = useMemo(
		() => drawn.findLastIndex((place) => !isSummary(rows[place] ?? [])) + 1,
		[drawn, rows],
	);
	const more = { hidden: plain - shown, of: plain, first, onMore: drawMore, onFirst: drawFirst };
	return { measured, whole, drawn, until, more };
}

/** A table's rows that are not folds (Other, a total) nor its button's own: the rows a reader counts. */
const PLAIN_ROWS = "tbody > tr:not(.dd-table-summary):not(.dd-table-more-row)";

/** A table's tile with the answer it draws, and the answer that one is the whole of, when it is one. */
type Drawn = TileRendererProps & {
	over: TileAnswer | undefined;
	/** Its columns as the answer has them, before the widget names them: what a heading edits. */
	plain: TileAnswer;
} & Pick<ShownColumns, "places" | "widths">;

/**
 * Every row and column: the groups, then Other and the total under them. Over time and the
 * whole (`time.whole`) its rows are the whole's, each group over the whole range, and the
 * buckets are what a row's small chart draws (`display.trend`).
 */
export function TableTile(props: TileRendererProps) {
	const { widget } = props;
	const plain = useMemo(() => tableAnswer(props.answer), [props.answer]);
	const over = plain === props.answer ? undefined : props.answer;
	const shown = useMemo(() => shownColumns(plain, widget), [plain, widget]);
	return <Rows {...props} {...shown} plain={plain} over={over} />;
}

/** What its headings edit, on a dashboard being edited; none where the table is only read. */
function useHeadingEdits({ plain, widget }: Drawn): HeadingEdits | undefined {
	const editing = useContext(TileEditingContext) !== undefined;
	return useMemo(() => {
		if (!editing) return;
		const names = namesOf(plain, widget.queries["main"]);
		return { columns: columnsOf(plain, names), widget };
	}, [editing, plain, widget]);
}

/** The table of the answer it is given. */
function Rows(props: Drawn) {
	const { columns, rows } = props.answer;
	const { places, widths } = props;
	const [sort, setSort] = useState<Sort>();
	const [table, fit] = useFit(props.answer);
	const cards = fit === "cards";
	const { measured, whole, drawn, until, more } = useRows(props, sort);
	const { compact, comparisons } = displayOf("table", props.widget.display);
	const comparison = useComparisons(columns, comparisons, props.drill, props);
	const { answer, widget } = props;
	const parts = useMemo(() => partsOf({ answer, widget }), [answer, widget]);
	const edits = useHeadingEdits(props);
	const row = (place: number, i: number) => (
		<Row
			key={place}
			cells={rows[place] ?? []}
			columns={columns}
			places={places}
			widths={widths}
			format={props}
			time={props.answer.time}
			measured={measured}
			whole={whole}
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
					places={places}
					widths={widths}
					edits={edits}
					sort={sort}
					onSort={sortable(rows) ? setSort : undefined}
					cards={cards}
					messages={props.messages}
					parts={parts}
				/>
				<tbody role={cards ? "rowgroup" : undefined}>
					{drawn.slice(0, until).map((place, i) => row(place, i))}
					{/* Where the rows not drawn would be, so what is read down the table adds up. */}
					{holdsRows(more) ? (
						<tr className="dd-table-more-row" role={cards ? "row" : undefined}>
							<td colSpan={places.length} role={cards ? "cell" : undefined}>
								<MoreRows
									{...more}
									rows={table}
									row={PLAIN_ROWS}
									tile={props}
									className="dd-table-more"
								/>
							</td>
						</tr>
					) : null}
					{drawn.slice(until).map((place, i) => row(place, until + i))}
				</tbody>
			</table>
			<TableNotes tile={props} measured={measured} />
		</>
	);
}
