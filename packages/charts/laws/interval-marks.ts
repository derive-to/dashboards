import {
	type IntervalRow,
	keyOf,
	type Measure,
	MUTED,
	pairKey,
	type Reference,
	type Scene,
	type Value,
} from "../src/index";
import { settled } from "./arbitraries";
import { reach } from "./drawn";
import { shownRows } from "./row-bars";
import { closed, of, stopsOf, texts } from "./scene";
import { offScale } from "./scene-data";
import { paintFor, palette, worthFor } from "./scene-reads";
import { ticksAlong } from "./scene-ticks";

// What the laws of an interval chart read off a scene, and what its rows owe, worked out from
// the rows given alone: which rows have an estimate and which a whole interval, where each
// interval stands to the line as its ends are written, the colour and the words that owes, and
// the order the rows are drawn in. Nothing here asks the chart what it meant.

/** What an interval chart's rows are read by: its measure, the line, its span's name and its palette place. */
type Read = {
	measure: Measure;
	reference: Reference | undefined;
	intervalLabel: string;
	slot: number;
};

/** A row with what is not finite taken as missing. */
export const settledRow = (row: IntervalRow<Value>): IntervalRow<Value> => ({
	...row,
	value: settled(row.value),
	low: settled(row.low),
	high: settled(row.high),
});

/** A row's estimate and both ends of its interval; nothing when it lacks any of the three. */
function wholeOf(row: IntervalRow<Value>) {
	const { value, low, high } = settledRow(row);
	return value === null || low === null || high === null ? undefined : { value, low, high };
}

/** Whether a row has an estimate: a dot to draw. */
export const valued = (row: IntervalRow<Value>) => settled(row.value) !== null;

/** Whether a row has its estimate and both ends: a band to draw, and something to judge. */
export const banded = (row: IntervalRow<Value>) => wholeOf(row) !== undefined;

/**
 * The rows in the order an interval chart owes them: as given; or by estimate, largest first, a
 * row with none after those that have one. Other is last whatever the order, and rows alike keep
 * the order they came in.
 */
export function asOrdered(
	rows: readonly IntervalRow<Value>[],
	sort: "given" | "value",
): IntervalRow<Value>[] {
	const group = (row: IntervalRow<Value>) => {
		if (row.other === true) return 2;
		return sort === "value" && !valued(row) ? 1 : 0;
	};
	const size = (row: IntervalRow<Value>) => (sort === "given" ? 0 : (settled(row.value) ?? 0));
	return rows
		.map((row, at) => ({ row, at }))
		.toSorted((a, b) => group(a.row) - group(b.row) || size(b.row) - size(a.row) || a.at - b.at)
		.map(({ row }) => row);
}

/** Every value an interval chart's scale is made for: each estimate, each whole interval's ends, and the line. */
const scaled = (rows: readonly IntervalRow<Value>[], reference: Reference | undefined) => [
	...rows.flatMap((row) => {
		const whole = wholeOf(row);
		return whole === undefined ? [settled(row.value)] : [whole.value, whole.low, whole.high];
	}),
	...(reference === undefined ? [] : [reference.value]),
];

/** The key the line a chart is judged by is paired under: no row's mark is keyed so. */
const THE_LINE = "the line";

/**
 * Every mark not at its value's place on one scale: each dot at its row's estimate, each band's
 * two ends at its row's low and high, and the line at the value it marks, each paired by the key
 * it carries, with every number under the rows where that scale puts it. `given` is the rows in
 * the chart's order; a row drawn where another is owed is a failure.
 */
export function offTheScale(
	scene: Scene,
	given: readonly IntervalRow<Value>[],
	read: Pick<Read, "measure" | "reference">,
): string[] {
	const shown = shownRows(given, scene);
	const line = read.reference;
	const data = [
		...shown.rows.flatMap((row) => {
			const whole = wholeOf(row);
			const value = settled(row.value);
			const key = keyOf(row);
			return [
				...(value === null ? [] : [{ key: pairKey(key, "value"), value }]),
				...(whole === undefined
					? []
					: [
							{ key: pairKey(key, "low"), value: whole.low },
							{ key: pairKey(key, "high"), value: whole.high },
						]),
			];
		}),
		...(line === undefined || shown.rows.length === 0
			? []
			: [{ key: THE_LINE, value: line.value }]),
	];
	const keyed = (key: string | undefined, end: string) =>
		key === undefined ? undefined : pairKey(key, end);
	const marks = [
		...of(scene, "dot", "circle").map((dot) => ({ key: keyed(dot.key, "value"), at: dot.cx })),
		...of(scene, "band", "rect").flatMap((band) => [
			{ key: keyed(band.key, "low"), at: band.x },
			{ key: keyed(band.key, "high"), at: band.x + band.width },
		]),
		...of(scene, "reference", "line").map((one) => ({ key: THE_LINE, at: one.x1 })),
	];
	const span = reach(scaled(given, line), { zero: false, reads: read.measure });
	const axis = { ticks: ticksAlong(scene, 0), reads: read.measure };
	return [...shown.astray, ...offScale(marks, data, { span, axis })];
}

/**
 * Where a row's whole interval stands to the line, as its ends are written: 1 clear above it, -1
 * clear below it, 0 across it (an end on the line, or one that reads as the line does, is
 * across); nothing for a row with no whole interval, or a chart with no line.
 */
function sideOf(
	row: IntervalRow<Value>,
	read: Pick<Read, "measure" | "reference">,
): -1 | 0 | 1 | undefined {
	const whole = wholeOf(row);
	const line = read.reference;
	if (whole === undefined || line === undefined) return undefined;
	const { text } = read.measure;
	if (whole.low > line.value && text(whole.low) !== text(line.value)) return 1;
	return whole.high < line.value && text(whole.high) !== text(line.value) ? -1 : 0;
}

/** Whether a scene writes worse and better at its axis's ends: what says a good or bad colour in words. */
export const sided = (scene: Scene) => {
	const ends = texts(scene, "axis-name");
	return ends.includes("worse") && ends.includes("better");
};

/**
 * The colour a row owes: the chart's own with no line to judge by; grey when it crosses the
 * line or has no whole interval; clear of it, good or bad by the side the measure says is better
 * where the picture says so in words (`said`), else the chart's own.
 */
function owedPaint(row: IntervalRow<Value>, read: Read, said: boolean): string {
	if (read.reference === undefined) return palette(read.slot);
	const side = sideOf(row, read);
	if (side === undefined || side === 0) return MUTED;
	return paintFor(side, said ? read.measure.better : undefined, palette(read.slot));
}

/** Whether two heights are one row's. */
const level = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * Each row drawn that wears a colour its data does not owe, on its band, its dot or what a
 * pointer is shown: rows are read by their height, so two of one key are told apart.
 */
export function miscoloured(
	scene: Scene,
	given: readonly IntervalRow<Value>[],
	read: Read,
): string[] {
	const shown = shownRows(given, scene);
	const stops = stopsOf(scene);
	const said = sided(scene);
	const wrong = shown.rows.flatMap((row, i) => {
		const stop = stops[i];
		const y = stop?.y ?? Number.NaN;
		const worn = [
			...of(scene, "band", "rect").flatMap((band) =>
				level(band.y + band.height / 2, y) ? [band.fill] : [],
			),
			...of(scene, "dot", "circle").flatMap((dot) => (level(dot.cy, y) ? [dot.fill] : [])),
			...(stop?.items ?? []).map((item) => item.color),
		];
		const owed = owedPaint(row, read, said);
		return worn.every((paint) => paint === owed) ? [] : [`${keyOf(row)} owes ${owed}`];
	});
	return [...shown.astray, ...wrong];
}

/** The words a row's stop owes beside its name: clear of the line, not settled, or that it has no interval. */
export function owedNote(row: IntervalRow<Value>, read: Read): string | undefined {
	if (!valued(row)) return undefined;
	if (!banded(row)) return `no ${read.intervalLabel}`;
	const side = sideOf(row, read);
	if (side === undefined) return undefined;
	if (side === 0) return "not settled";
	const { better } = read.measure;
	const way = better === undefined ? "" : side > 0 === (better === "up") ? ", better" : ", worse";
	return `clear of ${read.reference?.label ?? ""}${way}`;
}

/** An estimate as written, and its interval after it when the row has one and it is written. */
function numbersOf(row: IntervalRow<Value>, text: (value: number) => string, both: boolean) {
	const whole = wholeOf(row);
	const value = settled(row.value);
	if (value === null) return [];
	const span = whole === undefined || !both ? "" : ` (${text(whole.low)} to ${text(whole.high)})`;
	return [`${text(value)}${span}`];
}

/**
 * Whether the numbers a scene writes after its rows are what its rows drawn owe in one of the
 * three ways, each for every row: the estimate and its interval, the estimate alone, or none.
 */
export function numbersEven(
	scene: Scene,
	given: readonly IntervalRow<Value>[],
	text: (value: number) => string,
): boolean {
	const { rows } = shownRows(given, scene);
	const written = JSON.stringify(texts(scene, "value"));
	const ways = [
		rows.flatMap((row) => numbersOf(row, text, true)),
		rows.flatMap((row) => numbersOf(row, text, false)),
		[],
	];
	return ways.some((way) => JSON.stringify(way) === written);
}

/** How many of a list a sentence of a summary names before it counts the rest. */
const FEW = 4;

/** Some names in one list, as every summary lists many: the first few, then how many more. */
function listed(names: readonly string[]): string {
	const first = names.slice(0, FEW);
	const rest = names.length - first.length;
	const parted = first.some((name) => name.includes(",")) ? "; " : ", ";
	return [...first, ...(rest > 0 ? [`and ${rest.toLocaleString("en-US")} more`] : [])].join(parted);
}

/** How many rows a summary counts after some words: 3 for "Not settled: 3 rows."; none when it does not say. */
function countSaid(summary: string, words: string): number {
	const said = new RegExp(`${words}: (?<count>[\\d,]+) rows?\\.`, "u").exec(summary);
	return Number((said?.groups?.count ?? "0").replaceAll(",", ""));
}

/**
 * Every way a summary says other than its rows owe of the line: a side's rows not named in the
 * chart's order after "Clear above it" or "Clear below it", each with its estimate, and better
 * or worse as the side and the measure owe; a side named with no row clear on it; or a count of
 * the rows not settled, or of those with no interval, other than the data's.
 */
export function summaryOff(
	summary: string,
	given: readonly IntervalRow<Value>[],
	read: Read,
): string[] {
	const { text } = read.measure;
	const named = (side: number) =>
		given
			.filter((row) => sideOf(row, read) === side)
			.map((row) => `${row.label} (${text(settled(row.value) ?? 0)})`);
	const sides = [
		{ side: 1, opens: "Clear above it" },
		{ side: -1, opens: "Clear below it" },
	].flatMap(({ side, opens }) => {
		const names = named(side);
		const owed = closed(`${opens}${worthFor(side, read.measure.better)}: ${listed(names)}`);
		if (names.length === 0) return summary.includes(opens) ? [`${opens} with none clear`] : [];
		return summary.includes(owed) ? [] : [`owed: ${owed}`];
	});
	const across = given.filter((row) => sideOf(row, read) === 0).length;
	const bare = given.filter((row) => valued(row) && !banded(row)).length;
	return [
		...sides,
		...(countSaid(summary, "Not settled") === across ? [] : [`${String(across)} not settled`]),
		...(countSaid(summary, "No interval") === bare ? [] : [`${String(bare)} with no interval`]),
	];
}
