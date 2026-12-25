import {
	type DisplayOf,
	isMark,
	type ResultCell,
	type ResultColumn,
	roleOf,
} from "@derive-to/dashboards-core";
import { memo, useMemo } from "react";
import { isValue } from "../columns";
import type { TileDrill } from "../drill/props";
import { groupText, rawCellText } from "../format";
import { Cell, type CellAt, rowMark } from "./table-cells";
import { isSummary, isTotal } from "./table-scale";

// One row of a table: its cells, a run of marks that fold dimensions as one heading, and what
// a click on it opens.

/** The cells of the columns in sight as table cells: a run of equal marks is one cell spanning its columns. */
function spans(
	cells: readonly ResultCell[],
	places: readonly number[],
): { cell: ResultCell; at: number; span: number }[] {
	const out: { cell: ResultCell; at: number; span: number }[] = [];
	for (const at of places) {
		const cell = cells[at] ?? null;
		const last = out.at(-1);
		if (last !== undefined && isMark(cell) && isMark(last.cell) && last.cell.mark === cell.mark)
			last.span += 1;
		else out.push({ cell, at, span: 1 });
	}
	return out;
}

export type RowProps = Pick<
	CellAt,
	"format" | "measured" | "whole" | "place" | "cards" | "time" | "widths"
> & {
	cells: readonly ResultCell[];
	columns: readonly ResultColumn[];
	/** The places of the columns in sight, in their order. */
	places: readonly number[];
	/** Whether the total is the next row: this one's rule is then drawn in full. */
	ruled: boolean;
	comparison: ReturnType<typeof useComparisons>;
	drill?: TileDrill | undefined;
};

/** Which fold a row is, for its look: a total, the rest as Other, or neither. */
const markOf = (cells: readonly ResultCell[]) => {
	if (isTotal(cells)) return "all";
	return isSummary(cells) ? "other" : undefined;
};

type Comparison = { open: () => void; place: number; label: string };
type Cells = readonly ResultCell[];

/** Keep a comparable row’s accessible name and action when sorting or resizing the table. */
export function useComparisons(
	columns: readonly ResultColumn[],
	groups: DisplayOf<"table">["comparisons"],
	drill: TileDrill | undefined,
	format: CellAt["format"],
) {
	const { locale, percentPlaces, messages, timeZone } = format;
	return useMemo(() => {
		if (!groups || !drill?.compareGroups) return;
		const openGroup = drill.compareGroups.bind(drill);
		const place = columns.findIndex((c) => roleOf(c) === "dimension");
		if (place < 0) return;
		const labels = columns.flatMap((column, i) => (isValue(column) ? [] : [{ column, i }]));
		const known = new WeakMap<Cells, Comparison>();
		return (cells: Cells) => {
			const cached = known.get(cells);
			if (cached) return cached;
			const name = rawCellText(cells[place]);
			if (name === undefined || !Object.hasOwn(groups, name) || isSummary(cells)) return;
			const fields = groups[name];
			if (!fields) return;
			const [member, thenBy] = fields;
			const open = openGroup(cells, {
				by: "comparison",
				member,
				...(thenBy !== undefined && { thenBy }),
			});
			if (!open) return;
			const label = labels
				.map(({ column, i }) =>
					groupText(cells[i] ?? null, column, { locale, percentPlaces, messages, timeZone }),
				)
				.join(" · ");
			const action = { open, place, label };
			known.set(cells, action);
			return action;
		};
	}, [columns, groups, drill, locale, percentPlaces, messages, timeZone]);
}

/** Whether the open drill started from this row: it stays marked while what is behind it is read. */
const openOf = (drill: TileDrill | undefined, cells: RowProps["cells"]) =>
	drill?.isOpen?.(cells) === true ? true : undefined;

/** The place of the column that names a row: the first group in sight, or -1. */
function headingOf(columns: readonly ResultColumn[], places: readonly number[]): number {
	const isGroup = (column: ResultColumn | undefined) =>
		column !== undefined && roleOf(column) === "dimension";
	return places.find((place) => isGroup(columns[place])) ?? -1;
}

/** What a row opens whole: its answer's one line, or the one line in sight of an answer of more. */
function wholeRow({ cells, columns, drill }: RowProps) {
	const [only, ...others] = columns.filter((column) => isValue(column));
	return drill?.props(cells) ?? (others.length > 0 ? undefined : drill?.props(cells, only?.id));
}

/** One table row. A row that folds dimensions is a summary, labelled where it folds them. */
function RowOf(props: RowProps) {
	const { cells, columns, places, ruled, drill, ...at } = props;
	const compare = props.comparison?.(cells);
	const mark = markOf(cells);
	// One line: the row opens whole, its heading cell holding the button. Several: each value
	// cell drills its own line. Either way the button is inside a cell (`rowMark`).
	const whole = rowMark(compare ? undefined : wholeRow(props));
	const placed = spans(cells, places);
	const heading = headingOf(columns, places);
	const holder = placed.some((s) => s.at === heading) ? heading : (placed[0]?.at ?? 0);
	const markAt = (place: number, column: ResultColumn | undefined) => {
		if (whole.button !== undefined) return place === holder ? whole.button : undefined;
		return column !== undefined && isValue(column) ? drill?.props(cells, column.id) : undefined;
	};
	const cellAt = { ...at, total: mark === "all", other: mark === "other" };
	return (
		<tr
			className={mark === undefined ? undefined : "dd-table-summary"}
			data-mark={mark}
			data-rule={ruled ? "full" : undefined}
			data-open={openOf(drill, cells)}
			role={at.cards ? "row" : undefined}
			{...whole.row}
		>
			{placed.map(({ cell, at: place, span }) => {
				const column = columns[place];
				return (
					<Cell
						key={column?.id ?? place}
						cell={cell}
						column={column}
						span={span}
						at={{ ...cellAt, heading: place === heading }}
						mark={markAt(place, column)}
						compare={compare?.place === place ? compare : undefined}
					/>
				);
			})}
		</tr>
	);
}

/**
 * A row is drawn again only when something of its own changes. A sort moves rows and changes
 * none, so it draws none of them again: each takes what it is drawn with as it is, not in an
 * object made anew at every draw.
 */
export const Row = memo(RowOf);
