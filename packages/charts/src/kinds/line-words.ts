import { signed, topAsWritten } from "../data/format";
import type { Series, TimeTable } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, worthSaid } from "../describe";
import type { Paint } from "../scene/types";
import { signPaint } from "../theme";
import { type Gap, type LineFill, sideAt } from "./line-fill";

// What a line chart says of a fill besides its marks: the sentences its summary gains, and what
// a pointer reads beside a value (the gap, with its sign) and the colour it is shown the value
// in. Only whole periods with both values are counted, and all of it goes by the gap as it is
// written (`Gap.sign`), as the fill's colour does, so the words and the picture cannot disagree.

/** A whole period with both values: its place, and its gap. */
type Judged = { i: number; gap: Gap };

const judgedOf = (fill: LineFill): Judged[] =>
	fill.gaps.flatMap((gap, i) => (gap === undefined ? [] : [{ i, gap }]));

/**
 * The period whose gap is the largest on one side, as the gaps are written: none among fewer
 * than two periods, or when the largest two read alike (`topAsWritten`).
 */
function furthest(fill: LineFill, judged: readonly Judged[], sign: number): Judged | undefined {
	const { measure } = fill.series;
	const { points } = fill;
	const size = (value: number) =>
		measure.share === true && points !== undefined ? points(value) : measure.text(value);
	return topAsWritten(
		judged,
		(one) => Math.abs(one.gap.a - one.gap.b),
		size,
		(one) => one.gap.sign === sign,
	);
}

/** "9 of 12 months": how many of the periods counted, in the grain's own word. */
const ofAll = (count: number, all: number, table: TimeTable) =>
	`${counted(count, "of", "of")} ${counted(all, table.x.grain)}`;

/** Whether above is the better side, said where the fill's colour says it: after "above", so it holds of any count. */
function aboveWorth(fill: LineFill): string {
	if (fill.against.kind === "series") return "";
	const worth = worthSaid(1, fill.series.measure);
	return worth === "" ? "" : `${worth},`;
}

/** "Revenue was above the period before in 9 of 12 months, by $4,200 at most (March 2026)". */
function betweenSaid(
	fill: LineFill,
	at: { table: TimeTable; titles: readonly string[]; against: string },
): string[] {
	const judged = judgedOf(fill);
	if (judged.length === 0) return [];
	const above = judged.filter((one) => one.gap.sign > 0);
	const top = furthest(fill, judged, 1);
	const most =
		top?.gap.text === undefined ? "" : `, by ${top.gap.text} at most (${at.titles[top.i] ?? ""})`;
	const count = ofAll(above.length, judged.length, at.table);
	return [`${fill.series.label} was above ${at.against}${aboveWorth(fill)} in ${count}${most}`];
}

/** A period's name with its gap, signed; with its value where a share's gap is not written. */
function named(one: Judged | undefined, fill: LineFill, titles: readonly string[]) {
	if (one === undefined) return;
	const { text, sign, a } = one.gap;
	const gap = text === undefined ? fill.series.measure.text(a) : signed(sign, text);
	return `${titles[one.i] ?? ""}, ${gap}`;
}

/** "Above Break-even in 9 of 12 months", then the period furthest above it and the one furthest below. */
function aroundSaid(
	fill: LineFill,
	at: { table: TimeTable; titles: readonly string[]; against: string },
): string[] {
	const judged = judgedOf(fill);
	if (judged.length === 0) return [];
	const above = judged.filter((one) => one.gap.sign > 0);
	const high = named(furthest(fill, judged, 1), fill, at.titles);
	const low = named(furthest(fill, judged, -1), fill, at.titles);
	return [
		`Above ${at.against}${aboveWorth(fill)} in ${ofAll(above.length, judged.length, at.table)}`,
		...(high === undefined ? [] : [`Furthest above: ${high}`]),
		...(low === undefined ? [] : [`Furthest below: ${low}`]),
	];
}

/**
 * The sentences a fill adds to the summary: in how many whole periods the series stood above
 * what it is read against, and by how much at most. The summary is English, as every summary is.
 */
export function fillSaid(fill: LineFill, table: TimeTable, titles: readonly string[]): string[] {
	const { against } = fill;
	if (against.kind === "level")
		return aroundSaid(fill, { table, titles, against: against.level.label });
	const name = against.kind === "before" ? "the period before" : against.series.label;
	return betweenSaid(fill, { table, titles, against: name });
}

/** What a gap is read against, as a pointer names it. */
function againstNamed(fill: LineFill, words: AllWords): string {
	const { against } = fill;
	if (against.kind === "before") return words.line.periodBefore;
	return against.kind === "series" ? against.series.label : against.level.label;
}

/**
 * What a pointer reads beside the value: the gap with its sign, and what it is to ("+$1,300 vs
 * the period before"). A share's gap with no writer of points is not written: read around a
 * level, the value says what it is read against, by its name and value; against a line, it
 * keeps the words it has.
 */
function asideOf(fill: LineFill, gap: Gap, words: AllWords): string | undefined {
	if (gap.text !== undefined)
		return `${signed(gap.sign, gap.text)} ${words.versus(againstNamed(fill, words))}`;
	const { against } = fill;
	if (against.kind !== "level") return undefined;
	return words.versus(`${against.level.label} ${fill.series.measure.text(against.level.value)}`);
}

/**
 * What a pointer finds at a bucket for the series a fill is of, past what every line chart
 * says: the gap beside its value, and, for a line read around a level, the colour of its side,
 * as the line wears it there. Nothing for another series, or a bucket with no gap: a period
 * that is not whole is not judged, and keeps the chart's own colour and words.
 */
export function gapItems(fill: LineFill, at: { table: TimeTable; words: AllWords; own: Paint }) {
	const { buckets } = at.table.x;
	return (series: Series, i: number): { aside?: string; color?: Paint } | undefined => {
		const gap = fill.gaps[i];
		if (series !== fill.series || gap === undefined) return undefined;
		const aside = asideOf(fill, gap, at.words);
		const side = sideAt(fill, buckets, i);
		const sided = fill.against.kind === "level" && side !== undefined;
		return {
			...(aside === undefined ? {} : { aside }),
			...(sided ? { color: signPaint(side, series.measure, at.own) } : {}),
		};
	};
}
