import {
	isMark,
	type ResultCell,
	type ResultColumn,
	type TileAnswer,
	type Widget,
} from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import type { LinkComponent } from "../context";
import type { TileDrill } from "../drill/props";
import { formatCell } from "../format";
import type { CellFormat, Messages } from "../messages";
import { ListTile } from "./list";

/**
 * What a renderer draws, and how: pass the props as `formatCell`'s format to use both. `drill`
 * is there when drilling is on: spread `drill.props(row, entry)` on a mark to make it open.
 */
export type TileRendererProps = {
	answer: TileAnswer;
	widget: Widget;
	locale?: string;
	messages: Messages;
	drill?: TileDrill;
	/** The provider's link component, for a renderer that links rows into the app. */
	link?: LinkComponent;
};
/** Draws one tile's answer. Register more by widget kind on the provider. */
export type TileRenderer = (props: TileRendererProps) => ReactNode;

const isMeasure = (column: ResultColumn) => column.id.startsWith("m") || column.id.startsWith("c");

const isAll = (cell: ResultCell) => isMark(cell) && cell.mark === "all";

/** A calc is what the query was built to show (a share, a rate); else its first value. */
const shownIndex = (columns: readonly ResultColumn[]) => {
	const calc = columns.findIndex((c) => c.id.startsWith("c") && c.signed !== true);
	return calc === -1 ? columns.findIndex((c) => isMeasure(c)) : calc;
};

/**
 * The first calc or value column, large, from the total row when there is one, else the first row;
 * a change calc (a signed column) sits under it.
 */
export function NumberTile(props: TileRendererProps) {
	const { answer } = props;
	const index = shownIndex(answer.columns);
	const change = answer.columns.findIndex((c) => c.signed === true);
	const row = answer.rows.find((cells) => cells.some((cell) => isAll(cell))) ?? answer.rows[0];
	const cell = row?.[index] ?? null;
	const entry = answer.columns[index]?.id;
	const marks = row === undefined ? undefined : props.drill?.props(row, entry);
	return (
		<div className="dd-number">
			{/* The full value on hover, should the tile ever be too narrow for it. */}
			<span
				className="dd-number-value"
				title={formatCell(cell, answer.columns[index], props)}
				{...marks}
			>
				{formatCell(cell, answer.columns[index], props)}
			</span>
			{change === -1 ? null : (
				<span className="dd-number-change">
					{formatCell(row?.[change] ?? null, answer.columns[change], props)}
				</span>
			)}
			<Before {...props} index={index} />
		</div>
	);
}

/** A cell as a number, for the change against the period before. */
const numberOf = (cell: ResultCell | undefined): number | undefined => {
	if (typeof cell === "number") return cell;
	if (cell !== null && typeof cell === "object" && "v" in cell) return Number(cell.v);
	return undefined;
};

const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/u;

/** A cell's exact digits ("12.50"), when it has them: exact cells, and whole JS numbers. */
const digitsOf = (cell: ResultCell | undefined): string | undefined => {
	if (typeof cell === "number") return Number.isSafeInteger(cell) ? String(cell) : undefined;
	if (cell !== null && typeof cell === "object" && "v" in cell && typeof cell.v === "string")
		return PLAIN_DECIMAL.test(cell.v) ? cell.v : undefined;
	return undefined;
};

/** A decimal as an integer of `scale` fraction digits: "12.5" at scale 2 is 1250n. */
const scaled = (digits: string, scale: number) => {
	const negative = digits.startsWith("-");
	const [whole = "0", fraction = ""] = digits.replace("-", "").split(".");
	return BigInt(`${negative ? "-" : ""}${whole}${fraction.padEnd(scale, "0")}`);
};

type Difference = { sign: number; size: ResultCell };

/** now − was in floats, for values that are not exact digits. */
function floatDifference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [x, y] = [numberOf(now), numberOf(was)];
	if (x === undefined || y === undefined) return undefined;
	return { sign: Math.sign(x - y), size: Math.abs(x - y) };
}

/** a − b of two decimal strings, exactly, as a cell of `type`. */
function exactDifference(a: string, b: string, type: string): Difference {
	const scale = Math.max(a.split(".")[1]?.length ?? 0, b.split(".")[1]?.length ?? 0);
	const d = scaled(a, scale) - scaled(b, scale);
	const abs = (d < 0n ? -d : d).toString().padStart(scale + 1, "0");
	const v = scale === 0 ? abs : `${abs.slice(0, -scale)}.${abs.slice(-scale)}`;
	return { sign: d === 0n ? 0 : d > 0n ? 1 : -1, size: { t: type, v } as ResultCell };
}

/**
 * now − was, exactly when both are exact (a 2^53 amount that moved by 1 moved by 1), else in
 * floats; its sign and its size as a cell to format. Undefined when either is not a number.
 */
function difference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [a, b] = [digitsOf(now), digitsOf(was)];
	if (a === undefined || b === undefined) return floatDifference(now, was);
	const type = typeof now === "object" && now !== null && "t" in now ? now.t : "decimal";
	return exactDifference(a, b, type);
}

/** What the period before says: "+17 from 0", "No change from 12", or the bare value when it is not a number. */
function beforeText(
	props: TileRendererProps,
	column: ResultColumn,
	now: ResultCell | undefined,
	was: ResultCell,
): string {
	const wasText = formatCell(was, column, props);
	const delta = difference(now, was);
	if (delta === undefined) return props.messages.drillBefore(wasText);
	if (delta.sign === 0) return props.messages.beforeSame(wasText);
	const change = `${delta.sign > 0 ? "+" : "−"}${formatCell(delta.size, column, props)}`;
	return props.messages.beforeChange(change, wasText);
}

/**
 * The change against the period before, when the answer compares ("+17 from 0"): it opens that
 * period's rows. No value before (a rate over no rows) says nothing, so it is left out.
 */
function Before(props: TileRendererProps & { index: number }) {
	const { answer, index } = props;
	const before = answer.compare?.rows[0];
	const column = answer.columns[index];
	const was = before?.[index] ?? null;
	if (before === undefined || column === undefined || was === null) return null;
	const marks = props.drill?.props(before, column.id);
	const text = beforeText(props, column, answer.rows[0]?.[index], was);
	// Its name says it is the period before ("+17 from 0. Open what is behind it."), not a bare 0.
	const named =
		marks === undefined ? marks : { ...marks, "aria-label": props.messages.drillMark(text) };
	return (
		<span className="dd-number-before" {...named}>
			{text}
		</span>
	);
}

type RowProps = {
	cells: readonly ResultCell[];
	columns: readonly ResultColumn[];
	format: CellFormat & { messages: Messages };
	drill?: TileDrill | undefined;
};

/** Cells as table cells: a run of equal marks is one cell spanning its columns. */
function spans(cells: readonly ResultCell[]): { cell: ResultCell; at: number; span: number }[] {
	const out: { cell: ResultCell; at: number; span: number }[] = [];
	for (const [at, cell] of cells.entries()) {
		const last = out.at(-1);
		if (last !== undefined && isMark(cell) && isMark(last.cell) && last.cell.mark === cell.mark)
			last.span += 1;
		else out.push({ cell, at, span: 1 });
	}
	return out;
}

/** One table row. A row that folds dimensions is a summary, labelled where it folds them. */
function Row({ cells, columns, format, drill }: RowProps) {
	const summary = cells.some((cell) => isMark(cell));
	// One line: the row is the mark. Several: each value cell drills its own line.
	const whole = drill?.props(cells);
	const cellMarks = (column: ResultColumn | undefined) =>
		whole === undefined && column !== undefined && isMeasure(column)
			? drill?.props(cells, column.id)
			: undefined;
	return (
		<tr className={summary ? "dd-table-summary" : undefined} {...whole}>
			{spans(cells).map(({ cell, at, span }) => {
				const column = columns[at];
				const numeric = column !== undefined && isMeasure(column);
				if (isMark(cell))
					return (
						<th key={column?.id ?? at} scope="row" colSpan={span}>
							{formatCell(cell, column, format)}
						</th>
					);
				return (
					<td key={column?.id ?? at} data-numeric={numeric} {...cellMarks(column)}>
						{cell === null && column !== undefined && !numeric
							? format.messages.drillNone(column.label)
							: formatCell(cell, column, format)}
					</td>
				);
			})}
		</tr>
	);
}

/** Every row and column: the groups, then Other and the total under them. */
export function TableTile(props: TileRendererProps) {
	const { answer } = props;
	const { columns } = answer;
	const keys = columns.filter((c) => !isMeasure(c)).length;
	return (
		<table className="dd-table">
			<thead>
				<tr>
					{columns.map((c) => (
						<th key={c.id} scope="col" data-numeric={isMeasure(c)}>
							{c.label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{answer.rows.map((cells) => (
					<Row
						key={JSON.stringify(cells.slice(0, keys))}
						cells={cells}
						columns={columns}
						format={props}
						drill={props.drill}
					/>
				))}
			</tbody>
		</table>
	);
}

export const BUILTIN_RENDERERS: Record<string, TileRenderer> = {
	number: NumberTile,
	table: TableTile,
	list: ListTile,
};
