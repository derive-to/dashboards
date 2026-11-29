import { numberWriters } from "@derive-to/dashboards-core";
import { BAD, GOOD, type Measure, MUTED, type Points } from "../src/index";

// How a change is written and read, as the laws state it apart from `src`: which way it reads
// as having gone, the arrow or the sign that says so, the colour and the words it owes, and how
// a percent is written. Passed on by `scene-reads.ts`, where every law finds them.

/**
 * Which way a change from one finite value to another reads as having gone, by the library's
 * rule stated here apart from `src`: 1 up, -1 down, 0 none. Two values that read alike went
 * nowhere, whatever the measure. Past that, a share with a host's points writer went the way it
 * moved unless its size reads as the points of none; a share with no writer, the way its two
 * values read; any other measure the way its two values read, unless the change itself reads as
 * none (written as zero is).
 */
export function wayAsWritten(
	from: number,
	to: number,
	measure: Pick<Measure, "share" | "text">,
	points?: Points,
): -1 | 0 | 1 {
	const moved = to > from ? 1 : to < from ? -1 : 0;
	if (measure.text(from) === measure.text(to)) return 0;
	const size = Math.abs(to - from);
	if (measure.share !== true) return measure.text(size) === measure.text(0) ? 0 : moved;
	return points !== undefined && points(size) === points(0) ? 0 : moved;
}

/**
 * Which way a value lies from a level, read from the difference as written, by the library's
 * rule stated here apart from `src`: 1 above, -1 below, 0 none. Around a level the difference
 * itself is what a chart writes, so it lies the way it does unless its size reads as the size of
 * none: in points for a share with a host's writer, else in the measure's own text. Two values
 * that read alike may still be written apart ("12%" and "12%", 0.6 pts). A share with no points
 * writer has no difference written, so it lies the way its two values read.
 */
export function wayFromLevel(
	level: number,
	value: number,
	measure: Pick<Measure, "share" | "text">,
	points?: Points,
): -1 | 0 | 1 {
	const moved = value > level ? 1 : value < level ? -1 : 0;
	const size = Math.abs(value - level);
	if (measure.share !== true) return measure.text(size) === measure.text(0) ? 0 : moved;
	if (points === undefined) return wayAsWritten(level, value, measure);
	return points(size) === points(0) ? 0 : moved;
}

/** The arrow a way is said with: "↓" down, "→" level, "↑" up. */
export const arrowFor = (way: number) => ["↓", "→", "↑"][Math.sign(way) + 1] ?? "→";

/** The way a text's leading arrow says a change went: 1 up, -1 down, 0 level or none. */
export const wayIn = (text: string) => (text.startsWith("↑") ? 1 : text.startsWith("↓") ? -1 : 0);

/** The sign a way is written with: "+" up, "−" down (the minus sign, not a hyphen), none level. */
export const signFor = (way: number) => ["−", "", "+"][Math.sign(way) + 1] ?? "";

/** The way a text's leading sign says a change went: 1 for "+", -1 for "−", 0 for none. */
export const signIn = (text: string) => (text.startsWith("+") ? 1 : text.startsWith("−") ? -1 : 0);

/** What a summary owes after a change that went a way: whether that was the measure's better way; nothing for no change, or where neither way is better. */
export function worthFor(way: number, better: "up" | "down" | undefined): string {
	if (better === undefined || way === 0) return "";
	return way > 0 === (better === "up") ? ", which is better" : ", which is worse";
}

/**
 * The colour a change owes by the way it went, in every kind that colours one: `neutral` where
 * the measure says neither way is better (a text's ink, a mark's own colour); grey where it
 * went no way, or nothing written says which; else good the better way and bad the other.
 */
export function paintFor(way: number, better: "up" | "down" | undefined, neutral: string): string {
	if (better === undefined) return neutral;
	if (way === 0) return MUTED;
	return way > 0 === (better === "up") ? GOOD : BAD;
}

/** A percent as every writer of the library writes one (core's one writer), in the laws' locale. */
const EN = numberWriters()("en-US");

/** The least share written as a number: a smaller one above zero reads "<0.01%". */
const LEAST_SHARE = 1e-4;

/** A share to some places, as a percent. */
const placed = (share: number, places: number) =>
	EN.styled(
		{ style: "percent", minimumFractionDigits: places, maximumFractionDigits: places },
		share,
	);

/**
 * A share as a reader reads it: a percent by core's one writer, under a hundredth of a percent
 * as under it, and within a hundredth of a percent of the whole as over what is left; a share
 * under the whole that the writer writes as the whole, to as many places as tell it apart.
 */
export function percentRead(share: number): string {
	if (share > 0 && share < LEAST_SHARE) return "<0.01%";
	if (share < 1 && share > 1 - LEAST_SHARE) return ">99.99%";
	const written = EN.text(share, { format: "percent", fraction: true });
	if (!(share > 0 && share < 1) || written !== "100%") return written;
	return placed(share, 1) === "100.0%" ? placed(share, 2) : placed(share, 1);
}

/** Each time a text says a change was better or worse, in the order it says them. */
export const worthsIn = (text: string) =>
	[...text.matchAll(/, which is (?:better|worse)(?=\.)/gu)].map((found) => found[0]);
