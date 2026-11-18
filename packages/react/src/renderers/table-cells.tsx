import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import type { CSSProperties, HTMLAttributes } from "react";
import { formatCell, plotValue } from "../format";
import type { CellFormat, Messages } from "../messages";
import { depthOf, isValue, reachOf } from "./table-scale";

// One cell of a table, by what it holds: words cut to one line with the whole text on hover, a
// number set to the right, yes or no as a quiet badge, a value with a bar as long as it stands
// beside its column's largest, or a cell shaded by its value. What a cell says is always the
// answer's own cell as its column writes it; the bar and the shade are drawn beside that.

/** How a column of values is drawn beyond its numbers. */
export type Measured = {
	/** What its values are measured against (`scaleOf`). */
	scale: number;
	/** The most characters any of its values is written in: the room its numbers keep beside a bar. */
	chars: number;
	bar: boolean;
	/** The least and the most of its values, when its cells are shaded by where they stand between them. */
	heat: { least: number; most: number } | undefined;
};

/** What every cell of a row is drawn with. */
export type CellAt = {
	format: CellFormat & { messages: Messages };
	/** The columns drawn beyond their numbers, by column id. */
	measured: ReadonlyMap<string, Measured>;
	/** Whether the row is a total: the sum of the rows above it takes no bar and no shade. */
	total: boolean;
	/** Whether the row is the rest, as Other: its bar is the grey of context. */
	other: boolean;
};

type Vars = CSSProperties & Record<`--dd-${string}`, string>;

/** A value with its bar: the bar in a track every row shares the length of, then the number in room every row shares. */
function Bar({
	text,
	reach,
	at,
}: {
	text: string;
	reach: number;
	at: Measured & { tone: string };
}) {
	const fill: Vars = { "--dd-fill": `${String(Math.round(reach * 1000) / 10)}%` };
	const room: Vars = { "--dd-chars": String(at.chars) };
	return (
		<span className="dd-table-bar">
			<span className="dd-table-bar-track">
				<span className="dd-table-bar-fill" data-tone={at.tone} style={fill} />
			</span>
			<span className="dd-table-bar-value" style={room}>
				{text}
			</span>
		</span>
	);
}

/** The tone of a value's bar: the rest in grey, a value below zero in the warning colour, else the first series' colour. */
function toneOf(cell: ResultCell, other: boolean) {
	if (other) return "other";
	return (plotValue(cell) ?? 0) < 0 ? "negative" : "series";
}

/** How deep a cell is shaded, as the style that says so; none for a column that is not shaded, or a cell with no value. */
function shadeOf(cell: ResultCell, how: Measured | undefined): Vars | undefined {
	const depth = how?.heat === undefined ? undefined : depthOf(cell, how.heat);
	return depth === undefined ? undefined : { "--dd-heat": String(Math.round(depth * 100) / 100) };
}

/** A cell of a column of values: its number, with its bar or its shade when the column draws one. */
function ValueCell(props: {
	cell: ResultCell;
	column: ResultColumn;
	at: CellAt;
	marks: HTMLAttributes<HTMLTableCellElement> | undefined;
}) {
	const { cell, column, at, marks } = props;
	const text = formatCell(cell, column, at.format);
	const how = at.total || cell === null ? undefined : at.measured.get(column.id);
	const reach = how === undefined ? 0 : reachOf(cell, how.scale);
	const shade = shadeOf(cell, how);
	return (
		<td
			data-numeric="true"
			data-label={column.label}
			data-empty={cell === null ? "true" : undefined}
			data-heat={shade === undefined ? undefined : "true"}
			style={shade}
			{...marks}
		>
			{how?.bar === true ? (
				<Bar text={text} reach={reach} at={{ ...how, tone: toneOf(cell, at.other) }} />
			) : (
				text
			)}
		</td>
	);
}

/** A cell of words: yes or no as a badge, anything else on one line, cut with its whole text on hover. */
function WordCell({ cell, column, at }: { cell: ResultCell; column: ResultColumn; at: CellAt }) {
	if (typeof cell === "boolean") {
		return (
			<td data-label={column.label}>
				<span className="dd-badge" data-tone={cell ? "accent" : "neutral"}>
					{formatCell(cell, column, at.format)}
				</span>
			</td>
		);
	}
	// A dimension with no value on a row is named as that ("No owner"), in the muted colour.
	const text =
		cell === null
			? at.format.messages.drillNone(column.label)
			: formatCell(cell, column, at.format);
	return (
		<td data-label={column.label} data-empty={cell === null ? "true" : undefined}>
			<span className="dd-table-text" title={text}>
				{text}
			</span>
		</td>
	);
}

/** One cell: a mark that folds dimensions as the row's heading, a value, or words. */
export function Cell(props: {
	cell: ResultCell;
	column: ResultColumn | undefined;
	span: number;
	at: CellAt;
	marks: HTMLAttributes<HTMLTableCellElement> | undefined;
}) {
	const { cell, column, at } = props;
	if (isMark(cell) || column === undefined)
		return (
			<th scope="row" colSpan={props.span}>
				{formatCell(cell, column, at.format)}
			</th>
		);
	return isValue(column) ? (
		<ValueCell cell={cell} column={column} at={at} marks={props.marks} />
	) : (
		<WordCell cell={cell} column={column} at={at} />
	);
}
