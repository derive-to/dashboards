import {
	cellDigits,
	displayOf,
	type LibraryWidgetKind,
	MINUS,
	type ResultCell,
	type ResultColumn,
	roleOf,
} from "@derive-to/dashboards-core";
import { type CSSProperties, useId } from "react";
import { isValue } from "../columns";
import { formatCell, formatTick, isTotal, plotValue, type Shape } from "../format";
import { formatHeadline } from "../headline";
import { answerIds } from "./entries";
import { type Difference, exactDifference } from "./exact";
import { ListTile } from "./list";
import type { TileRenderer, TileRendererProps } from "./props";
import { TableTile } from "./table";

export { TableTile } from "./table";
export type { TileRenderer, TileRendererProps };

/**
 * The column a number tile shows large: the entry its widget names, else a calc that is not a
 * change (what the query was built to show: a share, a rate), else its first value. The column
 * shown as the second figure is passed over, so a widget that names its query's one calc as
 * the second figure keeps its measure large.
 */
function shownIndex(columns: readonly ResultColumn[], named: string | undefined, second: number) {
	const asked = columns.findIndex((c) => c.id === named && isValue(c));
	if (asked !== -1) return asked;
	const free = (c: ResultColumn, at: number) => at !== second && c.signed !== true;
	const calc = columns.findIndex((c, at) => roleOf(c) === "calc" && free(c, at));
	if (calc !== -1) return calc;
	const value = columns.findIndex((c, at) => isValue(c) && free(c, at));
	return value === -1 ? columns.findIndex((c) => isValue(c)) : value;
}

/**
 * Which columns a number tile draws: the one shown large, the change under it (a signed calc),
 * and the second figure its widget names. `display` names entries as the widget's query does,
 * or as the answer does. A change is written once: it is never also the second figure, and it
 * is not repeated under itself when the widget shows it large.
 */
function figuresOf({ answer, widget }: TileRendererProps) {
	const display = displayOf("number", widget.display);
	const answerId = answerIds(widget);
	// Only a value is a figure: a name that reaches a group (stored before names were checked) is passed over.
	const at = (entry: string | undefined) =>
		entry === undefined
			? -1
			: answer.columns.findIndex((c) => c.id === answerId(entry) && isValue(c));
	const signed = answer.columns.findIndex((c) => c.signed === true);
	const asked = at(display.secondary);
	// Any change, not only the first: a second figure is never one.
	const second = answer.columns[asked]?.signed === true ? -1 : asked;
	const named = display.value === undefined ? undefined : answerId(display.value);
	const index = shownIndex(answer.columns, named, second);
	return { index, second, change: signed === index ? -1 : signed };
}

/**
 * A second, smaller figure under the number, beside its column's label ("30% Save rate"): the
 * entry the widget names, when the answer has it and it is not the number itself.
 */
function Secondary(
	props: TileRendererProps & { row: readonly ResultCell[] | undefined; at: number; shown: number },
) {
	const column = props.answer.columns[props.at];
	if (column === undefined || props.at === props.shown) return null;
	return (
		<span className="dd-number-secondary">
			<span className="dd-number-secondary-value">
				{formatCell(props.row?.[props.at] ?? null, column, props)}
			</span>{" "}
			{column.label}
		</span>
	);
}

/**
 * How many characters the headline is, for the theme to size it by: a long amount is set
 * smaller so it fits its tile, where a fixed size would cut it off.
 */
const fitted = (shown: string): CSSProperties & Record<"--dd-chars", number> => ({
	"--dd-chars": shown.length,
});

/**
 * The large number: its row (the total row when there is one, else the first), how it is
 * written in full and how it is written large, and what opens the rows behind it. It is
 * written large in whole units from a thousand up, unless its widget asks for it in full.
 */
function headlineOf(props: TileRendererProps, index: number) {
	const { answer } = props;
	const row = answer.rows.find((cells) => cells.some((cell) => isTotal(cell))) ?? answer.rows[0];
	const cell = row?.[index] ?? null;
	const column = answer.columns[index];
	const full = formatCell(cell, column, props);
	const shown = asHeadline(props, cell)(cell, column);
	return { row, full, shown, marks: headlineMarks(props, row, column, shown) };
}

/**
 * How the headline's figures are written: in full when its widget asks, else in the places of
 * `headline`, so a change and the period before add up to what the headline reads.
 */
const asHeadline =
	(props: TileRendererProps, headline: ResultCell) =>
	(cell: ResultCell, column: Partial<Shape> | undefined) =>
		displayOf("number", props.widget.display).full === true
			? formatCell(cell, column, props)
			: formatHeadline(cell, column, props, headline);

/**
 * What opens the rows behind the headline, named by its measure and the number as it is
 * written large: what is seen is what a screen reader says, with what it is a number of
 * ("Revenue $1,487,340").
 */
function headlineMarks(
	props: TileRendererProps,
	row: readonly ResultCell[] | undefined,
	column: ResultColumn | undefined,
	shown: string,
) {
	if (row === undefined || column === undefined) return;
	const marks = props.drill?.props(row, column.id, shown);
	const name = props.messages.drillMark(`${column.label} ${shown}`);
	return marks && { ...marks, "aria-label": name };
}

/**
 * The value in full when the headline rounds it: in the page, not only in a `title` that touch
 * and keyboard never reach. It describes the headline to a screen reader, and the theme shows
 * it under the headline while the headline has focus.
 */
function Full({ id, full, shown }: { id: string; full: string; shown: string }) {
	return full === shown ? null : (
		<span className="dd-number-full" id={id}>
			{full}
		</span>
	);
}

/**
 * One value, large, from the total row when there is one, else the first row; a change calc (a
 * signed column) sits under it, then a second figure when the widget names one.
 */
export function NumberTile(props: TileRendererProps) {
	const { answer } = props;
	const { index, second, change } = figuresOf(props);
	const { row, full, shown, marks } = headlineOf(props, index);
	// Past its least size a headline is written compact (`.dd-number-compact`), never cut.
	const at = plotValue(row?.[index] ?? null);
	const compact = at === null ? shown : formatTick(at, answer.columns[index], props.locale);
	const id = useId();
	const described = full === shown ? {} : { "aria-describedby": id };
	return (
		<div className="dd-number">
			{/* The value in full on hover, and in the page for touch and keyboard: a large amount is set in whole units. */}
			<span
				className="dd-number-value"
				title={full}
				style={fitted(shown)}
				{...described}
				{...marks}
			>
				<span className="dd-number-whole">{shown}</span>
				{compact.length >= shown.length ? null : (
					<span className="dd-number-compact" aria-hidden="true">
						{compact}
					</span>
				)}
			</span>
			<Full id={id} full={full} shown={shown} />
			{change === -1 ? null : (
				<span className="dd-number-change">
					{formatCell(row?.[change] ?? null, answer.columns[change], props)}
				</span>
			)}
			{/* The period before is the large number's, so it stands with it, over the second figure. */}
			<Before {...props} index={index} />
			<Secondary {...props} row={row} at={second} shown={index} />
		</div>
	);
}

/** A cell as a number, for the change against the period before. */
const numberOf = (cell: ResultCell | undefined): number | undefined => {
	if (typeof cell === "number") return cell;
	if (cell !== null && typeof cell === "object" && "v" in cell) return Number(cell.v);
	return undefined;
};

/** now − was in floats, for values that are not exact digits. */
function floatDifference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [x, y] = [numberOf(now), numberOf(was)];
	if (x === undefined || y === undefined) return undefined;
	return { sign: Math.sign(x - y), size: Math.abs(x - y) };
}

/**
 * now − was, exactly when both are exact (a 2^53 amount that moved by 1 moved by 1), else in
 * floats; its sign and its size as a cell to format. Undefined when either is not a number.
 */
function difference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [a, b] = [cellDigits(now), cellDigits(was)];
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
	const write = asHeadline(props, now ?? null);
	const wasText = write(was, column);
	const delta = difference(now, was);
	if (delta === undefined) return props.messages.drillBefore(wasText);
	if (delta.sign === 0) return props.messages.beforeSame(wasText);
	// Written in the unit of the value it stands beside: "+0.8 days", never "+19.2 hr" by "4.8 days".
	const shownNow = numberOf(now);
	const beside = shownNow === undefined ? column : { ...column, beside: shownNow };
	const change = `${delta.sign > 0 ? "+" : MINUS}${write(delta.size, beside)}`;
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
	// Its name says it is the period before of the measure ("Revenue +17 from 0. Open what is behind it."), not a bare 0.
	const name = props.messages.drillMark(`${column.label} ${text}`);
	const named = marks === undefined ? marks : { ...marks, "aria-label": name };
	return (
		<span className="dd-number-before" {...named}>
			{text}
		</span>
	);
}

/** The renderers every dashboard has: a number, a table and a list. */
export const BUILTIN_RENDERERS = {
	number: NumberTile,
	table: TableTile,
	list: ListTile,
} satisfies Partial<Record<LibraryWidgetKind, TileRenderer>>;
