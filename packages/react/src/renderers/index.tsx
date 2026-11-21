import {
	displayOf,
	isMark,
	type LibraryWidgetKind,
	type ResultCell,
	type ResultColumn,
	roleOf,
} from "@derive-to/dashboards-core";
import { type CSSProperties, useId } from "react";
import { isValue } from "../columns";
import { formatCell, formatTick, plotValue } from "../format";
import { formatHeadline } from "../headline";
import { answerIds } from "./entries";
import { ListTile } from "./list";
import { Before } from "./number-before";
import type { TileRenderer, TileRendererProps } from "./props";
import { TableTile } from "./table";

export { exactDigits } from "./exact";
export { fitted } from "./props";
export { TableTile } from "./table";
export type { TileRenderer, TileRendererProps };

const isAll = (cell: ResultCell) => isMark(cell) && cell.mark === "all";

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
const sizedTo = (shown: string): CSSProperties & Record<"--dd-chars", number> => ({
	"--dd-chars": shown.length,
});

/**
 * The large number: its row (the total row when there is one, else the first), how it is
 * written in full and how it is written large, and what opens the rows behind it. It is
 * written large in whole units from a thousand up, unless its widget asks for it in full.
 */
function headlineOf(props: TileRendererProps, index: number) {
	const { answer } = props;
	const row = answer.rows.find((cells) => cells.some((cell) => isAll(cell))) ?? answer.rows[0];
	const cell = row?.[index] ?? null;
	const column = answer.columns[index];
	const full = formatCell(cell, column, props);
	const inFull = displayOf("number", props.widget.display).full === true;
	const shown = (inFull ? formatCell : formatHeadline)(cell, column, props);
	return { row, full, shown, marks: headlineMarks(props, row, column, shown) };
}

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

/** The elements one is read with, as its one attribute; none when there are none. */
function readWith(...ids: (string | undefined)[]) {
	const given = ids.filter((id) => id !== undefined);
	return given.length === 0 ? {} : { "aria-describedby": given.join(" ") };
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
	// Read with its value in full where it is written short, and with what its mark is read
	// with already (the note of a tile not updated), both.
	const described = readWith(full === shown ? undefined : id, marks?.["aria-describedby"]);
	return (
		<div className="dd-number">
			{/* The value in full on hover, and in the page for touch and keyboard: a large amount is set in whole units. */}
			<span
				className="dd-number-value"
				title={full}
				style={sizedTo(shown)}
				{...marks}
				{...described}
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

/** The renderers every dashboard has: a number, a table and a list. */
export const BUILTIN_RENDERERS = {
	number: NumberTile,
	table: TableTile,
	list: ListTile,
} satisfies Partial<Record<LibraryWidgetKind, TileRenderer>>;
