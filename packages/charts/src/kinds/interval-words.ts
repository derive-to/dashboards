import { betterWay, said } from "../data/format";
import { keyOf } from "../data/rows";
import { counted, firstFew, noValue, shownOf, summary, worthSaid } from "../describe";
import type { HoverItem, HoverStop, SceneNode } from "../scene/types";
import {
	fieldText,
	type IntervalRow,
	missingOf,
	type Says,
	type Side,
	sideOf,
	wholeOf,
} from "./interval-data";
import { colorOf, type IntervalAt } from "./interval-marks";
import { rowStop } from "./row-chart";

// What an interval chart says besides its marks: what a pointer finds on each row, the line
// under the chart that names its bars, and the summary. Of a row judged by a line it says one of
// two things: that it is clear of the line, and on which side when the measure says which is
// better, or that it is not settled. It never calls a row that crosses the line no change: a
// wide interval does not say the estimate is small.

/** What the words of an interval chart are made from: its measure, its line, and the name of its span. */
export type Wording = Says & {
	/** What the span is: "95% interval". A span nobody can name is not drawn. */
	intervalLabel: string;
};

/** The words beside a row's name: clear of the line, not settled, or that it has no interval to judge. */
function noteOf(row: IntervalRow, at: Pick<IntervalAt, "words"> & Wording): string | undefined {
	const { interval } = at.words;
	if (row.value === null) return undefined;
	if (wholeOf(row) === undefined) return interval.noInterval(at.intervalLabel);
	const side = sideOf(row, at);
	if (side === undefined || at.reference === undefined) return undefined;
	if (side === 0) return interval.notSettled;
	const way = betterWay(side, at.measure);
	if (way === 0) return interval.clear(at.reference.label);
	return interval.clear(at.reference.label, way > 0 ? "better" : "worse");
}

/**
 * What a pointer finds on a row: its estimate, keyed `value`, then the two ends of its interval,
 * keyed `low` and `high`, when it has both; and beside its name, where it stands to the line.
 */
export function stopOf(
	row: IntervalRow,
	slot: number,
	at: IntervalAt & { nodes: readonly SceneNode[]; wording: Wording },
): HoverStop {
	const { frame, env, wording, words } = at;
	const color = colorOf(row, at);
	const y = frame.middle(slot);
	const item = (key: "value" | "low" | "high", label: string, value: number): HoverItem => ({
		key,
		label,
		value: fieldText(row, key, value, wording.measure.text),
		color,
		x: at.x(value),
		y,
	});
	const whole = wholeOf(row);
	const span = wording.intervalLabel;
	const items = [
		...(row.value === null ? [] : [item("value", wording.measure.label, row.value)]),
		...(whole === undefined
			? []
			: [
					item("low", words.interval.low(span), whole.low),
					item("high", words.interval.high(span), whole.high),
				]),
	];
	const note = noteOf(row, { ...wording, words });
	return {
		...rowStop(row.label, { frame, slot, key: keyOf(row), items, nodes: at.nodes, env }),
		...(note === undefined ? {} : { note }),
	};
}

/** The line under the chart that names its bars, when a row drawn has one. */
export const footnoteOf = (
	kept: readonly IntervalRow[],
	at: Pick<IntervalAt, "words"> & Wording,
): { footnote?: string } =>
	kept.some((row) => wholeOf(row) !== undefined)
		? { footnote: at.words.interval.bars(at.intervalLabel) }
		: {};

/** A row as a summary names it: its name, and its estimate as written. */
const named = (row: IntervalRow, wording: Wording) =>
	`${row.label} (${fieldText(row, "value", row.value ?? 0, wording.measure.text)})`;

/**
 * "Clear above it, which is better: B (4.2%)": the rows whose whole interval is on one side of
 * the line, the first few by name, and whether that side is the better one as the colour says
 * it. Nothing when no row is clear on that side.
 */
function clearSaid(rows: readonly IntervalRow[], side: Side, wording: Wording): string | undefined {
	const clear = rows.filter((row) => sideOf(row, wording) === side);
	if (clear.length === 0) return undefined;
	const where = side > 0 ? "above" : "below";
	const worth = worthSaid(side, wording.measure);
	return `Clear ${where} it${worth}: ${firstFew(clear, (row) => named(row, wording))}`;
}

/** What a chart with a line says of it: the line, the rows clear of it on each side, and how many are not settled. */
function judgedSaid(rows: readonly IntervalRow[], wording: Wording): (string | undefined)[] {
	const line = wording.reference;
	if (line === undefined) return [];
	const at = wording.measure.text(line.value);
	const across = rows.filter((row) => sideOf(row, wording) === 0).length;
	return [
		said(line.label) === undefined
			? `Judged by a line at ${at}`
			: `Judged by ${line.label}, at ${at}`,
		clearSaid(rows, 1, wording),
		clearSaid(rows, -1, wording),
		across > 0 ? `Not settled: ${counted(across, "row")}` : undefined,
	];
}

/**
 * What an interval chart shows: of what, what its spans are, how many rows it was given and
 * drew, which rows are clear of its line and how many are not settled, how many have an
 * estimate and no interval, and how many have no estimate.
 */
export function describeInterval(
	rows: readonly IntervalRow[],
	at: Wording & { shown: number },
): string {
	const missing = missingOf(rows);
	return summary(
		[
			`Interval chart of ${at.measure.label}`,
			`each estimate with its ${at.intervalLabel}`,
			shownOf(rows.length, at.shown, "row"),
		],
		[
			...judgedSaid(rows, at),
			missing.interval > 0 ? `No interval: ${counted(missing.interval, "row")}` : undefined,
			noValue(missing.value, "row"),
		],
	);
}
