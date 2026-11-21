import {
	type BarOptions,
	type BarRow,
	keyOf,
	type Measure,
	type Scene,
	type TextMeasurer,
	type Value,
} from "../src/index";
import { settled } from "./arbitraries";
import { type Bounds, closed, of, textBoxes } from "./scene";
import { GAP } from "./scene-data";
import { paintsOff, palette } from "./scene-reads";

// What the laws of ranked bars read off a scene, worked out from the scene and the rows alone:
// where each bar's number is written against its bar's end, what colour each bar wears, and
// which row its summary owes as the highest.
// The colours are the laws' own palette and places (`laws/scene-reads.ts`), not the chart's.

type Bar = ReturnType<typeof of<"rect">>[number];

/** How far a number beside a bar is from the bar's end, or from a tick that stands between the two. */
const apart = (number: Bounds, bar: Bar, edges: readonly number[]) => {
	const right = number.left >= bar.x + bar.width / 2;
	const end = right ? bar.x + bar.width : bar.x;
	// The tick stands between when it is past the bar's end, on the number's side, before the number.
	const between = edges.filter((x) =>
		right ? x >= end && x <= number.left : x <= end && x >= number.right,
	);
	return right ? number.left - Math.max(end, ...between) : Math.min(end, ...between) - number.right;
};

/**
 * Every bar whose number is not written beside it: its box further than the house gap from the
 * bar's end, or from the tick when the tick stands between the two; or over the bar or the tick.
 * A bar with no number written is none of these: whether numbers are written is another law's.
 */
export function farNumbers(scene: Scene, measure: TextMeasurer): string[] {
	const numbers = textBoxes(scene, measure).filter((text) => text.part === "value");
	const ticks = of(scene, "against", "line");
	return of(scene, "bar", "rect").flatMap((bar) => {
		const mid = bar.y + bar.height / 2;
		const number = numbers.find(
			(text) => Math.abs((text.box.top + text.box.bottom) / 2 - mid) < 0.5,
		);
		if (number === undefined) return [];
		const edges = ticks.filter((t) => Math.min(t.y1, t.y2) <= mid && Math.max(t.y1, t.y2) >= mid);
		const gap = apart(
			number.box,
			bar,
			edges.map((t) => t.x1),
		);
		return gap >= -0.5 && gap <= GAP.value + 0.5
			? []
			: [`${number.text} of ${String(bar.key)} is ${String(gap)} off`];
	});
}

/**
 * Every colour a row is drawn in that the palette rule does not owe it (`paintsOff`), on its bar
 * and in its tooltip: grey out of focus, whatever colour it brings; else the colour it brings;
 * else Other's grey; else its slot's place among the rows with slots (two rows a palette apart
 * never share one); else the chart's own. Rows' keys must be their own.
 */
export const offPaint = (
	scene: Scene,
	rows: readonly BarRow<Value>[],
	options: BarOptions,
): string[] =>
	paintsOff(
		scene,
		rows.map((row) => ({
			keys: [keyOf(row)],
			slot: row.slot,
			color: row.color,
			other: row.other,
			quiet: options.focus !== undefined && !options.focus.includes(keyOf(row)),
		})),
		palette(options.slot ?? 0),
	);

/**
 * The row a bar chart owes as its highest, worked out from the rows given: of two rows or more
 * with a value (Other aside), the one with the largest; none when the two largest read alike.
 */
function highestOwed(rows: readonly BarRow<Value>[], measure: Measure) {
	const valued = rows.flatMap((row) => {
		const value = settled(row.value);
		return row.other === true || value === null ? [] : [{ row, value }];
	});
	const [first, second] = valued.toSorted((a, b) => b.value - a.value);
	const tied =
		second === undefined || measure.text(second.value) === measure.text(first?.value ?? 0);
	return tied ? undefined : first;
}

/**
 * Every way a summary names the highest row other than its data owes: a row named where none
 * is owed, or the one owed not named once, with its value as the host or the measure writes it.
 */
export function highestOff(
	summary: string,
	rows: readonly BarRow<Value>[],
	measure: Measure,
): string[] {
	const owed = highestOwed(rows, measure);
	const count = summary.split("Highest: ").length - 1;
	if (owed === undefined) return count === 0 ? [] : [summary];
	const own = owed.row.text === undefined || owed.row.text === "" ? undefined : owed.row.text;
	const said = closed(`Highest: ${owed.row.label}, ${own ?? measure.text(owed.value)}`);
	return count === 1 && summary.includes(said) ? [] : [`${summary} (owed: ${said})`];
}
