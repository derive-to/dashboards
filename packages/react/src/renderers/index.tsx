import {
	displayOf,
	formulaRefs,
	type LibraryWidgetKind,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type Widget,
} from "@derive-to/dashboards-core";
import { type CSSProperties, type ReactNode, useId } from "react";
import { isValue } from "../columns";
import { formatCell, formatTick, isTotal, plotValue } from "../format";
import { formatFull, headlineWriterOf } from "../headline";
import { levelReading } from "../level-reading";
import { answerIds } from "./entries";
import { ListTile } from "./list";
import { Before } from "./number-before";
import { readTarget, type Target, TargetLine } from "./number-target";
import { figuresAnswer } from "./number-whole";
import type { TileRenderer, TileRendererProps } from "./props";
import { TableTile } from "./table";

export { drawsItself, fitted } from "./props";
export { TableTile } from "./table";
export type { TileRenderer, TileRendererProps };

/**
 * The calcs of a widget's query that read the period before, by the id each has in the answer:
 * a change from that period, or its value alone. Neither is the number of the period asked for.
 */
function beforeIds(
	widget: { queries?: Widget["queries"] },
	answerId: (entry: string) => string,
): ReadonlySet<string> {
	const calcs = widget.queries?.main?.calc ?? [];
	const before = calcs.filter((c) => formulaRefs(c.formula).some((r) => r.of === "previous"));
	return new Set(before.map((c) => answerId(c.id)));
}

/**
 * The column a number tile shows large: the entry its widget names, else a calc of the period
 * asked for (what the query was built to show: a share, a rate), else its first value. Never,
 * unasked, a change (a signed column) or a calc that reads the period before (`before`): its
 * value alone is a figure, but not this period's. The columns shown as the second figure and
 * as the target (`taken`) are passed over, so a widget that names its query's one calc as the
 * second figure or the target keeps its measure large.
 */
function shownIndex(
	columns: readonly ResultColumn[],
	named: string | undefined,
	passed: { taken: readonly number[]; before: ReadonlySet<string> },
) {
	const asked = columns.findIndex((c) => c.id === named && isValue(c));
	if (asked !== -1) return asked;
	const free = (c: ResultColumn, at: number) =>
		!passed.taken.includes(at) && c.signed !== true && !passed.before.has(c.id);
	const calc = columns.findIndex((c, at) => roleOf(c) === "calc" && free(c, at));
	if (calc !== -1) return calc;
	const value = columns.findIndex((c, at) => isValue(c) && free(c, at));
	return value === -1 ? columns.findIndex((c) => isValue(c)) : value;
}

/**
 * Which columns a number tile draws: the one shown large, the change under it (a signed calc),
 * the second figure its widget names, and the target the number fills toward. `display` names
 * entries as the widget's query does, or as the answer does. A change is written once: it is
 * never also the second figure, and it is not repeated under itself when the widget shows it
 * large. The target is the line under the number: never also the second figure or the change,
 * and no target at all when it names the number itself.
 */
export function figuresOf({ answer, widget }: Pick<TileRendererProps, "answer" | "widget">) {
	const display = displayOf("number", widget.display);
	const answerId = answerIds(widget);
	// Only a value is a figure: a name that reaches a group (stored before names were checked) is passed over.
	const at = (entry: string | undefined) =>
		entry === undefined
			? -1
			: answer.columns.findIndex((c) => c.id === answerId(entry) && isValue(c));
	const signed = answer.columns.findIndex((c) => c.signed === true);
	const goal = at(display.target);
	const asked = at(display.secondary);
	// Any change, not only the first: a second figure is never one.
	const second = answer.columns[asked]?.signed === true || asked === goal ? -1 : asked;
	const named = display.value === undefined ? undefined : answerId(display.value);
	const before = beforeIds(widget, answerId);
	const index = shownIndex(answer.columns, named, { taken: [second, goal], before });
	const target = goal === index ? -1 : goal;
	return { index, second, target, change: signed === index || signed === target ? -1 : signed };
}

/**
 * A second, smaller figure under the number, beside its column's label ("30% Save rate"): the
 * entry the widget names, when the answer has it and it is not the number itself. It opens the
 * rows behind it as the large number does.
 */
function Secondary(
	props: TileRendererProps & { row: readonly ResultCell[] | undefined; at: number; shown: number },
) {
	const column = props.answer.columns[props.at];
	if (column === undefined || props.at === props.shown) return null;
	const written = formatCell(props.row?.[props.at] ?? null, column, props);
	const marks = headlineMarks(props, props.row, column, written);
	return (
		<span className="dd-number-secondary">
			<span className="dd-number-secondary-value" {...marks}>
				{written}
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

/** The row a number tile reads its figures from: the total row when there is one, else the first. */
const rowOf = (answer: TileRendererProps["answer"]) =>
	answer.rows.find((cells) => cells.some((cell) => isTotal(cell))) ?? answer.rows[0];

/**
 * The large number: its row (the total row when there is one, else the first), how it is
 * written in full and how it is written large, and what opens the rows behind it. It is
 * written large in whole units from a thousand up, unless its widget asks for it in full.
 */
function headlineOf(props: TileRendererProps, index: number) {
	const { answer } = props;
	const row = rowOf(answer);
	const cell = row?.[index] ?? null;
	const column = answer.columns[index];
	const shown = headlineWriterOf(props.widget)(cell, column, props);
	const full = formatFull(cell, column, props);
	return { row, full, shown, marks: headlineMarks(props, row, column, shown) };
}

/**
 * A number tile's large number as text, as the tile writes it: for a number outside a tile
 * (a bound value in a page's sentence). None when the answer has no figure to show.
 */
export function headlineText(
	props: Pick<TileRendererProps, "answer" | "widget" | "locale" | "messages" | "timeZone">,
): string | undefined {
	const answer = figuresAnswer(props.answer);
	const { index } = figuresOf({ widget: props.widget, answer });
	const column = answer.columns[index];
	if (column === undefined) return undefined;
	return headlineWriterOf(props.widget)(rowOf(answer)?.[index] ?? null, column, props);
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
 * and keyboard never reach. It describes the headline to a screen reader (a description reads a
 * hidden element too), and the theme shows it under the headline while the headline has focus.
 */
function Full({ id, full, shown }: { id: string; full: string; shown: string }) {
	return full === shown ? null : (
		// Read once, as the headline's description: hidden from the tree so it is not read again.
		<span className="dd-number-full" id={id} aria-hidden="true">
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
 * The value a number tile shows large, as a column of its answer by bucket: what a small trend
 * beside the number draws. Undefined when the answer has no whole, no buckets, or the tile
 * shows no value. `index` is the column's place in `answer.columns`, so a caller reads
 * `answer.rows[i][index]`; the tile itself reads the whole, whose columns have no time column.
 */
export function headlineColumn(
	props: TileRendererProps,
): { column: ResultColumn; index: number } | undefined {
	const { answer } = props;
	if (answer.whole === undefined || (answer.time?.buckets.length ?? 0) === 0) return undefined;
	const read = figuresAnswer(answer);
	const shown = read.columns[figuresOf({ ...props, answer: read }).index];
	if (shown === undefined) return undefined;
	// By id: the whole's columns are the answer's without the time column, so places differ.
	const index = answer.columns.findIndex((c) => c.id === shown.id);
	const column = answer.columns[index];
	return column === undefined ? undefined : { column, index };
}

/**
 * The large number and its target (`display.target`), read as a number tile reads them: from
 * the whole range's figures with `time.whole`, from the total row, else the first. None when
 * the widget names no target the answer has as a value, or either has no value.
 */
export function numberTarget(props: TileRendererProps): Target | undefined {
	const answer = figuresAnswer(props.answer);
	const { index, target } = figuresOf({ ...props, answer });
	return targetIn(answer, rowOf(answer), { index, target });
}

/** The number at `index` and its target at `target`, read in a row of an answer's figures. */
function targetIn(
	answer: TileRendererProps["answer"],
	row: readonly ResultCell[] | undefined,
	at: { index: number; target: number },
): Target | undefined {
	const value = answer.columns[at.index];
	const named = answer.columns[at.target];
	// A target with no reading of its own takes the number's; one in another reading is none.
	const goal = named === undefined || value === undefined ? undefined : levelReading(named, value);
	if (value === undefined || goal === undefined) return undefined;
	return readTarget(
		{ column: value, cell: row?.[at.index] ?? null },
		{ column: goal, cell: row?.[at.target] ?? null },
	);
}

/**
 * The large number with the small trend beside it (`course`): the trend stands at the number's
 * own height, and the number is sized by its own box (`.dd-number-lead`), so the trend takes
 * none of the room the number reads. With no course the number is as it was.
 */
function Lead({ course, children }: { course: ReactNode; children: ReactNode }) {
	if (course === undefined || course === null) return children;
	return (
		<div className="dd-number-head">
			<div className="dd-number-lead">{children}</div>
			<div className="dd-number-course">{course}</div>
		</div>
	);
}

/**
 * What a number tile writes: one value, large, from the total row when there is one, else the
 * first row; a change calc (a signed column) under it, the period before, then a second figure
 * when the widget names one. It is handed the answer its figures are read from. A course is
 * laid beside the large value alone: the lines under it keep the tile's whole width.
 */
function Figures(props: TileRendererProps & { course: ReactNode }) {
	const { answer, course } = props;
	const { index, second, target, change } = figuresOf(props);
	const { row, full, shown, marks } = headlineOf(props, index);
	const reached = targetIn(answer, row, { index, target });
	// Past its least size a headline is written compact (`.dd-number-compact`), never cut.
	const at = plotValue(row?.[index] ?? null);
	const compact = at === null ? shown : formatTick(at, answer.columns[index], props.locale);
	const id = useId();
	// Read with its value in full where it is written short, and with what its mark is read
	// with already (the note of a tile not updated), both.
	const described = readWith(full === shown ? undefined : id, marks?.["aria-describedby"]);
	return (
		<>
			<Lead course={course}>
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
			</Lead>
			{/* How much of its target the number has reached: what the number is read against. */}
			<TargetLine {...props} target={reached} />
			{change === -1 ? null : (
				<span className="dd-number-change">
					{formatCell(row?.[change] ?? null, answer.columns[change], props)}
				</span>
			)}
			{/* The period before is the large number's, so it stands with it, over the second figure. */}
			<Before {...props} index={index} />
			<Secondary {...props} row={row} at={second} shown={index} />
		</>
	);
}

/**
 * One value, large, with how it moved and a second figure (`Figures`). With a whole
 * (`time.whole`) every figure is the whole range's, never a bucket's. A chart kit may hand it a
 * small trend (`course`), which it lays beside the large value, or under it in a narrow tile;
 * or, with `ring`, a ring of how much of its target is reached, which it lays in the same
 * place, a square of the trend's height.
 */
export function NumberTile({
	course,
	ring,
	...props
}: TileRendererProps & { course?: ReactNode; ring?: boolean }) {
	const given = course !== undefined && course !== null;
	const marked = given
		? { "data-course": "true", ...(ring === true ? { "data-ring": "true" } : {}) }
		: {};
	return (
		<div className="dd-number" {...marked}>
			<Figures {...props} answer={figuresAnswer(props.answer)} course={course} />
		</div>
	);
}

/** The renderers every dashboard has: a number, a table and a list. */
export const BUILTIN_RENDERERS = {
	number: NumberTile,
	table: TableTile,
	list: ListTile,
} satisfies Partial<Record<LibraryWidgetKind, TileRenderer>>;
