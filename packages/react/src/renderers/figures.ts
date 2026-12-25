import {
	displayOf,
	formulaRefs,
	type ResultColumn,
	roleOf,
	type Widget,
} from "@derive-to/dashboards-core";
import { isValue } from "../columns";
import { isTotal } from "../format";
import { headlineWriterOf } from "../headline";
import type { CellFormat } from "../messages";
import { answerIds } from "./entries";
import { figuresAnswer } from "./number-whole";
import type { TileRendererProps } from "./props";

// Which of an answer's columns a number tile draws, and its large number as text. Plain
// functions with no React in them: the tile reads them, and so does a number written outside a
// tile (a data page's filling step, in Node, where React is not installed).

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

/** The row a number tile reads its figures from: the total row when there is one, else the first. */
export const rowOf = (answer: TileRendererProps["answer"]) =>
	answer.rows.find((cells) => cells.some((cell) => isTotal(cell))) ?? answer.rows[0];

/**
 * A number tile's large number as text, as the tile writes it: for a number outside a tile
 * (a bound value in a page's sentence). None when the answer has no figure to show.
 */
export function headlineText(
	props: Pick<TileRendererProps, "answer" | "widget"> & CellFormat,
): string | undefined {
	const answer = figuresAnswer(props.answer);
	const { index } = figuresOf({ widget: props.widget, answer });
	const column = answer.columns[index];
	if (column === undefined) return undefined;
	return headlineWriterOf(props.widget)(rowOf(answer)?.[index] ?? null, column, props);
}
