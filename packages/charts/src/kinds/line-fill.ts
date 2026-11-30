import { follows } from "../data/buckets";
import { refuseUnknownKeys } from "../data/clean";
import {
	changeWritten,
	differenceWritten,
	movedAsWritten,
	type Points,
	type Written,
} from "../data/format";
import { ChartInputError } from "../data/input-error";
import { type Kept, once } from "../data/remember";
import type { Bucket, Measure, Reference, Series, TimeTable, Value } from "../data/types";

// What a line chart fills, before any of it is drawn: the space between a series and what it
// is read against (its own period before, another series, or a level), bucket by bucket. A
// bucket has a gap only where both values are there and its period is whole: a part-month
// against a whole one is not a shortfall. Which side a gap is on is read from the difference as
// it is written, so the fill's colour, the sign beside the value and the counts in the summary
// all go by one rule: between two lines, the shared rule of a change; around a level, the
// difference itself, which is all a pointer reads there. The fill is cut where the two edges cross, on the straight line between
// two buckets, which is why a chart that fills draws its lines straight.

/** What a line chart is asked to fill, and how a share's gap is written. */
export type FillOptions = {
	/**
	 * One key: the space between that series and its own comparison period (`Series.previous`)
	 * is filled. Two keys: the space between those two series.
	 */
	between?: readonly [string] | readonly [string, string];
	/** The level the line is read around. */
	around?: Reference;
	/**
	 * How a gap is written when the values are shares: "4 pts" for a size of 4, never signed.
	 * Without it a share's gap is not written as a difference, which would read as a share.
	 */
	points?: Points;
};

/** What a series is read against: its own period before, another series, or a level. */
type Against =
	| { kind: "before" }
	| { kind: "series"; series: Series }
	| { kind: "level"; level: Reference };

/** A bucket's two values, and the gap between them as written: its size with no sign, and its side. */
export type Gap = Written & { a: number; b: number };

/** A fill as asked for: the series whose line is its first edge, what that is read against, and each bucket's gap. */
export type LineFill = {
	series: Series;
	against: Against;
	/** Each bucket's gap; none where a value is missing or the period is not whole. */
	gaps: readonly (Gap | undefined)[];
	/** How a share's gap is written, when the host says how. */
	points: Points | undefined;
};

/** What a gap is written by: the measure, and the host's way of writing points for a share. */
type Says = { measure: Measure; points?: Points | undefined };

/**
 * How far a value stands from what it is read against, as written with no sign, and on which
 * side: the shared rule of a change (`changeWritten`), from the other value to this one. A gap
 * that reads as none is written as none, whatever is left of it past the measure's digits.
 */
function gapWritten(a: number, b: number, says: Says): Written {
	const { measure, points } = says;
	const written = changeWritten({ from: b, to: a }, measure, {
		points,
		own: () => ({ text: measure.text(Math.abs(a - b)), sign: movedAsWritten(b, a, measure.text) }),
	});
	if (written.sign !== 0 || written.text === undefined) return written;
	return { sign: 0, text: measure.share === true ? points?.(0) : measure.text(0) };
}

/**
 * How far a value stands from a level, as written with no sign, and on which side: read from
 * the difference as written (`differenceWritten`), since around a level that is what a pointer
 * reads, even where the value and the level read alike; by the shared rule where a share's
 * difference has no way to be written.
 */
function levelGapWritten(a: number, b: number, says: Says): Written {
	const { measure, points } = says;
	const write = measure.share === true ? points : measure.text;
	return differenceWritten(a - b, write) ?? gapWritten(a, b, says);
}

/** How a bucket's gap is written: from a level, or between two lines. */
type GapWriter = (a: number, b: number, says: Says) => Written;

/** Each bucket's gap between two runs of values, place for place. */
function gapsOf(
	buckets: readonly Bucket[],
	edges: { a: readonly Value[]; b: readonly Value[] },
	says: Says & { written: GapWriter },
): (Gap | undefined)[] {
	return buckets.map((bucket, i) => {
		const [a, b] = [edges.a[i] ?? null, edges.b[i] ?? null];
		const gapless = a === null || b === null || bucket.partial !== undefined;
		return gapless ? undefined : { a, b, ...says.written(a, b, says) };
	});
}

/**
 * Refuses keys that are not one or two of the series drawn, as a focus key that names nothing is
 * refused: a misspelt key would fill nothing and say nothing of it.
 */
function refuseKeys(table: TimeTable, keys: readonly string[]): void {
	if (keys.length === 0 || keys.length > 2)
		throw new ChartInputError(
			"between",
			"Expected one series key, to fill to its own period before, or two, to fill between two series.",
		);
	const known = new Set(table.series.map((s) => s.key));
	refuseUnknownKeys(keys, { keys: known, what: "a series key", field: "between" });
}

/**
 * What a series is filled to: the other series named with it, else its own period before. One
 * series named twice, and one named alone with no period before, are refused.
 */
function againstOf(series: Series, other: Series | undefined): Against {
	if (other === series)
		throw new ChartInputError("between[1]", "Expected a second series, not the first again.");
	if (other !== undefined) return { kind: "series", series: other };
	if (series.previous?.some((value) => value !== null) !== true)
		throw new ChartInputError(
			"between[0]",
			`Series "${series.key}" has no period before to fill to. Give it previous values, or name a second series.`,
		);
	return { kind: "before" };
}

/** The fill between a series and its own period before, or between two series. */
function betweenOf(
	table: TimeTable,
	keys: readonly string[],
	points: Points | undefined,
): LineFill | undefined {
	refuseKeys(table, keys);
	const [series, other] = keys.map((key) => table.series.find((s) => s.key === key));
	// Its key was checked, so the first series is there: this only tells the types so.
	if (series === undefined) return;
	const against = againstOf(series, other);
	const edges = { a: series.values, b: other?.values ?? series.previous ?? [] };
	const says = { measure: series.measure, points, written: gapWritten };
	return { series, against, gaps: gapsOf(table.x.buckets, edges, says), points };
}

/** The fill between one series and a level. A table of no series has nothing to read around it. */
function aroundOf(
	table: TimeTable,
	level: Reference,
	points: Points | undefined,
): LineFill | undefined {
	if (!Number.isFinite(level.value))
		throw new ChartInputError("around.value", "Expected a finite number.");
	if (table.series.length > 1)
		throw new ChartInputError(
			"around",
			`Expected one series: one line is read around a level, and this table draws ${String(table.series.length)}.`,
		);
	const [series] = table.series;
	if (series === undefined) return;
	const edges = { a: series.values, b: series.values.map(() => level.value) };
	const says = { measure: series.measure, points, written: levelGapWritten };
	const against: Against = { kind: "level", level };
	return { series, against, gaps: gapsOf(table.x.buckets, edges, says), points };
}

/**
 * Each table's fill as it was last asked for (`once`): reading one writes every bucket's gap,
 * which a chart drawn again at a new size (a resize) does not do again.
 */
const READ: Kept<TimeTable, LineFill | undefined> = new WeakMap();

/**
 * The fill a line chart is asked for, read against the series it draws; none when it is asked
 * for none. A key that is no series drawn, one key with no period before, a level for more than
 * one series, and both fills at once are refused: a line is read against one thing.
 */
export function fillOf(table: TimeTable, options: FillOptions): LineFill | undefined {
	const { between, around, points } = options;
	if (between !== undefined && around !== undefined)
		throw new ChartInputError(
			"around",
			"Expected between or around, not both: a line is read against one thing.",
		);
	if (between !== undefined)
		return once(READ, table, [...between, points], () => betweenOf(table, between, points));
	if (around === undefined) return;
	const asked = [around.value, around.label, points];
	return once(READ, table, asked, () => aroundOf(table, around, points));
}

/** A place along a fill: where it stands across, each edge's value there, and its side as written; no side where it is not judged. */
export type Station = { x: number; a: number; b: number; sign: number | undefined };

/** A stretch of a fill, or of a line read around a level, on one side: its places in order across. */
export type Stretch = { sign: number | undefined; stations: readonly Station[] };

type Piece = { sign: number | undefined; from: Station; to: Station };

/**
 * The way from one place to the next, cut in two where the edges cross between them: where the
 * straight lines through the two places' values meet. Two places on one side, or one of them on
 * neither, are one piece on that side; a place that is not judged leaves the piece unjudged.
 */
function cut(from: Station, to: Station): Piece[] {
	if (from.sign === undefined || to.sign === undefined) return [{ sign: undefined, from, to }];
	if (from.sign * to.sign >= 0) return [{ sign: from.sign === 0 ? to.sign : from.sign, from, to }];
	const [before, after] = [from.a - from.b, to.a - to.b];
	const share = before / (before - after);
	const value = from.b + share * (to.b - from.b);
	const cross = { x: from.x + share * (to.x - from.x), a: value, b: value, sign: 0 };
	return [
		{ sign: from.sign, from, to: cross },
		{ sign: to.sign, from: cross, to },
	];
}

/** Pieces in a row, joined wherever the side does not change. */
function joined(pieces: readonly Piece[]): Stretch[] {
	const stretches: { sign: number | undefined; stations: Station[] }[] = [];
	for (const piece of pieces) {
		const open = stretches.at(-1);
		if (open !== undefined && open.sign === piece.sign) open.stations.push(piece.to);
		else stretches.push({ sign: piece.sign, stations: [piece.from, piece.to] });
	}
	return stretches;
}

/** The runs of places between breaks, in order. */
function runsIn<T>(places: readonly (T | undefined)[]): T[][] {
	const runs: T[][] = [[]];
	for (const place of places) {
		if (place === undefined) runs.push([]);
		else runs.at(-1)?.push(place);
	}
	return runs.filter((run) => run.length > 0);
}

/**
 * Places in their order across, a break (nothing) wherever nothing joins two of them, as
 * stretches each on one side: cut where the edges cross, and never joined across a break.
 */
export const stretchesOf = (stations: readonly (Station | undefined)[]): Stretch[] =>
	runsIn(stations).flatMap((run) => joined(run.slice(1).flatMap((to, i) => cut(run[i] ?? to, to))));

/**
 * The buckets a fill runs through, by their place, a break (nothing) wherever it stops: before a
 * bucket with no gap, and where the data skips a bucket.
 */
export function placesOf(
	gaps: readonly (Gap | undefined)[],
	buckets: readonly Bucket[],
): (number | undefined)[] {
	return gaps.flatMap((gap, i) => {
		if (gap === undefined) return [undefined];
		return i > 0 && !follows(buckets, i) ? [undefined, i] : [i];
	});
}

/** Whether two buckets next to each other both have a gap, with no bucket skipped between them. */
const joins = (fill: LineFill, buckets: readonly Bucket[], later: number) =>
	fill.gaps[later - 1] !== undefined && fill.gaps[later] !== undefined && follows(buckets, later);

/**
 * The side a bucket's value is drawn on, as its line and a pointer's swatch wear it: its own as
 * written; for a value on neither side, the side of the stretch the line reaches it by, since a
 * point on the level is where that stretch ends; nothing for a bucket that is not judged (no
 * value, or a period that is not whole).
 */
export function sideAt(fill: LineFill, buckets: readonly Bucket[], i: number): number | undefined {
	const gap = fill.gaps[i];
	if (gap === undefined || gap.sign !== 0) return gap?.sign;
	if (joins(fill, buckets, i)) return fill.gaps[i - 1]?.sign;
	return joins(fill, buckets, i + 1) ? fill.gaps[i + 1]?.sign : 0;
}
