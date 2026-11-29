import {
	arrowed,
	arrowOf,
	changeWritten,
	differenceWritten,
	movedAsWritten,
	type Percent,
	type Points,
	signed,
	type Written,
} from "../data/format";
import { ChartInputError } from "../data/input-error";
import type { Measure, Reference } from "../data/types";
import type { BarRow } from "./bars-data";

// What ranked bars are read against besides zero, and how far a bar is from it as written. A
// chart reads its bars against nothing more; or each against a goal of its own (the row's
// `against`), shown as a band behind the bar, or, for a limit to stay under, as its tick alone;
// or all against one level, which the bars then start at. How far and which way are written and
// read by the one rule every kind goes by (`changeWritten`), so a gap's arrow, its colour and
// the words about it cannot disagree.

/** How a bar's distance from what it is read against is written. */
export type Says = {
	measure: Measure;
	/** How a share's difference is written: "4 pts" for a size of 4, never signed. */
	points: Points | undefined;
	/** How a share of a goal is written: the chart's one percent writer. */
	percent: Percent;
};

/**
 * What the bars are read against: zero alone; a goal for each row, with a band to it unless the
 * goal is a limit to stay under; or one level for every row.
 */
export type Against =
	| { kind: "zero" }
	| { kind: "goal"; band: boolean }
	| { kind: "level"; level: Reference };

/** What a chart asks its bars to be read against, and where it asks for their names. */
type Asked = {
	measure: Measure;
	goal?: boolean;
	names?: "beside" | "inside";
	around?: Reference;
};

/** The first row a chart read around a level cannot place, and why: nothing when every row has a place. */
function unplaced(rows: readonly BarRow[], level: number): ChartInputError | undefined {
	const ticked = rows.findIndex((row) => row.against !== undefined);
	if (ticked !== -1)
		return new ChartInputError(
			`rows[${String(ticked)}].against`,
			"Expected no tick of its own on a row read around a level: a bar is read against one thing. Leave `against` out, or `around`.",
		);
	// Two numbers at the far ends of what a float holds are further apart than a float can say.
	const far = rows.findIndex((row) => row.value !== null && !Number.isFinite(row.value - level));
	return far === -1
		? undefined
		: new ChartInputError(
				`rows[${String(far)}].value`,
				"Expected a value whose difference from the level is a finite number.",
			);
}

/** The level a chart is read around, checked: a finite number, with every row placed around it. */
function levelOf(around: Reference, rows: readonly BarRow[]): Reference {
	if (!Number.isFinite(around.value))
		throw new ChartInputError("around.value", "Expected a finite number.");
	const refused = unplaced(rows, around.value);
	if (refused !== undefined) throw refused;
	return around;
}

/**
 * What a chart's bars are read against, from what it asks. A goal and a level together are
 * refused, as a row's own tick with a level is: a bar is read against one thing. So are names
 * inside the bars with a goal: a band, a bar and a name are too much for one row. The rows are
 * the rows as given, so a refusal names a row by its place there.
 */
export function againstOf(asked: Asked, rows: readonly BarRow[]): Against {
	const goal = asked.goal === true;
	if (goal && asked.names === "inside")
		throw new ChartInputError(
			"names",
			'Expected "beside" with a goal: a band, a bar and a name are too much for one row.',
		);
	if (goal && asked.around !== undefined)
		throw new ChartInputError(
			"goal",
			"Expected a goal for each row or a level for all, not both: a bar is read against one thing.",
		);
	if (asked.around !== undefined) return { kind: "level", level: levelOf(asked.around, rows) };
	// An empty band would read as behind where less is better: a limit is its tick alone.
	return goal ? { kind: "goal", band: asked.measure.better !== "down" } : { kind: "zero" };
}

/** The number the bars are counted from: zero, or the level they are read around. */
export const originOf = (against: Against) => (against.kind === "level" ? against.level.value : 0);

/** Whether a row's bar or its tick runs left of zero. */
const below = (row: BarRow) => (row.value ?? 0) < 0 || (row.against ?? 0) < 0;

/** Whether any bar or tick runs left of zero: the numbers then keep room on both sides. */
export const anyBelow = (rows: readonly BarRow[]) => rows.some((row) => below(row));

/**
 * Whether each row's name is written inside its bar: when asked, and no bar runs left, where a
 * name cannot sit. So not with a value or a tick below zero, and not around a level, where a bar
 * runs left whenever its row is under it: the names then go beside the bars, as when not asked.
 */
export const namesInside = (asked: Asked, rows: readonly BarRow[], against: Against) =>
	asked.names === "inside" && against.kind === "zero" && !anyBelow(rows);

/**
 * How far a row is from what it is read against, as a number to rank rows by, and how that
 * number is written: as a share of its goal, in points, or as the measure writes a distance.
 */
export type Far = { far: number; write: (far: number) => string; form: "share" | "points" | "own" };

/**
 * How far one number is from another (`Far`), by the form the distance is written in: a share's
 * in points when the host says how; else a share of where it is read from, when that is asked
 * (`relative`: a goal), is above zero and gives a number; else the distance itself. Nothing where
 * no distance is written: a share with no way to write points, or one past what a float holds.
 */
export function farOf(
	ends: { from: number; to: number; relative: boolean },
	says: Says,
): Far | undefined {
	const far = Math.abs(ends.to - ends.from);
	if (!Number.isFinite(far)) return undefined;
	if (says.measure.share === true)
		return says.points === undefined ? undefined : { far, write: says.points, form: "points" };
	const share = far / ends.from;
	return ends.relative && ends.from > 0 && Number.isFinite(share)
		? { far: share, write: says.percent, form: "share" }
		: { far, write: says.measure.text, form: "own" };
}

/** Two numbers, one read from the other, and how the distance between them is written when the measure is no share. */
type Apart = { from: number; to: number; own: () => string | undefined };

/**
 * How far one number is from another as written, with no sign, and which way it reads as lying:
 * by the shared rule (`changeWritten`), so a share's distance is in points when the host says
 * how and is not written when it does not, and nothing that reads as no distance has a way.
 */
const apartWritten = (ends: Apart, says: Says): Written =>
	changeWritten(ends, says.measure, {
		points: says.points,
		own: () => ({
			text: ends.own(),
			sign: movedAsWritten(ends.from, ends.to, says.measure.text),
		}),
	});

/**
 * A value's gap from its goal as written: a percent of the goal when the goal is above zero and
 * that percent is a number, else the plain difference; a share's in points.
 */
export function gapOf(value: number, goal: number, says: Says): Written {
	const ends = { from: goal, to: value };
	const own = () => {
		const far = farOf({ ...ends, relative: true }, says);
		return far?.write(far.far);
	};
	return apartWritten({ ...ends, own }, says);
}

/**
 * A value's difference from a level as written, in the measure's full form or its short one
 * (`form`); a share's in points. Its way is read from the difference as written
 * (`differenceWritten`), even where the two values read alike; a share with no way to write
 * points has none written, so the shared rule reads its way from its two values.
 */
export function differenceOf(
	at: { value: number; level: number; form?: "text" | "tick" },
	says: Says,
): Written {
	const write = says.measure.share === true ? says.points : says.measure[at.form ?? "text"];
	const own = () => undefined;
	return (
		differenceWritten(at.value - at.level, write) ??
		apartWritten({ from: at.level, to: at.value, own }, says)
	);
}

/** A distance with the sign of the way it lies ("+18%", "−2.6"); nothing when it is not written. */
export const signedOf = ({ text, sign }: Written) =>
	text === undefined ? undefined : signed(sign, text);

/** The gap written after a row's number, and the way it lies: what its colour goes by. */
export type Gap = { text: string; sign: number };

/**
 * The gap written after a row's number: the arrow of the way its value lies from its goal, then
 * how far ("↑ 18%"); how far alone where it reads as on the goal; the arrow alone where how far
 * is not written (a share with no way to write points). Nothing for a row with no goal, or a
 * gap with nothing to say.
 */
export function gapAfter(row: BarRow, value: number, says: Says): Gap | undefined {
	if (row.against === undefined) return undefined;
	const { text, sign } = gapOf(value, row.against, says);
	const said = text === undefined ? arrowOf(sign) : arrowed(sign, text);
	return said === "" ? undefined : { text: said, sign };
}

/** A row's number with its gap after it, as one text. */
export const withGap = (number: string, gap: Gap | undefined) =>
	gap === undefined ? number : `${number} ${gap.text}`;
