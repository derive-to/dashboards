import { least, most } from "../data/range";
import type { Env, Series, TimeTable } from "../data/types";
import { wordsOf } from "../data/words";
import { LEAST_PLOT } from "../layout/frame";
import { timeScale } from "../scale/time";
import { placeable, placeOn } from "../scale/value";
import type { Box } from "../scene/types";
import { INK, TEXT } from "../theme";
import { changeParts, type Stat } from "./stat-data";
import { END_ROOM } from "./time-chart";

// Where a stat's parts go: its title, its number and its change from the top, each only when
// it fits, and its course in the box under them. In a picture too short for all of them the
// change goes first, then the number, then the course: nothing is ever set below the picture.
// In one too narrow for its change, what the change is read against goes before its arrow.

/** The number: large, since it is the headline. The stat's own. */
export const BIG = { size: 30, weight: 650, fill: INK };
/**
 * Where each of the stat's lines starts, from the top, and where the course starts under them.
 * The stat's own: they are set around its large number, not by the line heights of a header.
 */
export const TOPS = { title: 1, number: 23, change: 60, under: 86 };
/** The room between the number and the course, when the change has no room to be written. */
const CLEAR = 8;
/** The smallest the number is set: a name's size. */
const SMALLEST = TEXT.name.size;
/** Room kept inside the course's box: above and below the line, and either side for the dot at its end. */
const INSET = { down: 4, left: 4, right: END_ROOM };

/** The course's series, and where each of its values sits. */
type Course = {
	series: Series;
	center: (index: number) => number;
	place: (value: number) => number;
};

export type StatLayout = {
	/** Whether the title is drawn, and the number as it is set (or not at all). */
	title: boolean;
	number: { text: string; size: number } | undefined;
	/**
	 * How much of the change is written: all of it; its arrow and how far alone, when what it is
	 * read against has no room beside them; or none of it.
	 */
	change: "all" | "head" | "none";
	plot: Box;
	/** The course under the number; nothing with no values, or no room. */
	course: Course | undefined;
};

/** The size a text is set at to fit the width: the number's own, or smaller; nothing when even the smallest is too wide. */
function sizeFor(text: string, env: Env): number | undefined {
	const wide = env.measure(text, BIG);
	if (wide <= env.width) return BIG.size;
	const size = Math.floor((BIG.size * env.width) / wide);
	return size >= SMALLEST ? size : undefined;
}

/**
 * The number, never cut: a cut number is a wrong one. Too long for the tile, it is set smaller;
 * too long even then, it is written in its short form ($1.2T); and left out when that does not
 * fit either, or when the picture is too short for it.
 */
function numberOf(stat: Stat, env: Env): StatLayout["number"] {
	const [fit] = [stat.text, stat.short].flatMap((text) => {
		const size = text === undefined ? undefined : sizeFor(text, env);
		return text === undefined || size === undefined ? [] : [{ text, size }];
	});
	return fit === undefined || TOPS.number + fit.size > env.height ? undefined : fit;
}

/**
 * How much of the change has room, across (measured as it is set) and down. What it is read
 * against gives way first: the arrow and how far it went are the tile's one reading of good or
 * bad, so they are kept alone before the change is given up.
 */
function changeShown(stat: Stat, env: Env): StatLayout["change"] {
	if (stat.change === undefined || TOPS.change + TEXT.name.size > env.height) return "none";
	const { head, tail } = changeParts(stat.change, wordsOf(env).versus);
	const wide = env.measure(head, TEXT.value);
	if (wide + env.measure(tail, TEXT.name) <= env.width) return "all";
	return wide <= env.width ? "head" : "none";
}

/** Where the course goes in its box; nothing for a course with no values. */
function courseOf(table: TimeTable, plot: Box): Course | undefined {
	const [series] = table.series;
	const values =
		series === undefined ? [] : series.values.filter((v) => v !== null).map((v) => placeable(v));
	if (series === undefined || values.length === 0) return undefined;
	// A stat shows shape, not size, so its scale runs from its least value to its greatest, not
	// from zero; a course of one value runs level through the middle of its box.
	const scale = placeOn(
		{ min: least(values), max: most(values), ticks: [] },
		plot.y + plot.height - INSET.down,
		plot.y + INSET.down,
	);
	const place = (value: number) => scale(placeable(value));
	const time = timeScale(
		table.x,
		{ from: plot.x + INSET.left, to: plot.x + plot.width - INSET.right },
		false,
	);
	return { series, center: time.center, place };
}

/** Where the stat's parts go, and which of them have room. */
export function layoutOf(stat: Stat, table: TimeTable | undefined, env: Env): StatLayout {
	const change = changeShown(stat, env);
	const top = change === "none" ? TOPS.change + CLEAR : TOPS.under;
	const plot: Box = {
		x: 0,
		y: top,
		width: env.width,
		height: Math.max(1, env.height - top - INSET.down),
	};
	return {
		title: TOPS.title + TEXT.subtitle.size <= env.height,
		number: numberOf(stat, env),
		change,
		plot,
		course: table === undefined || plot.height < LEAST_PLOT ? undefined : courseOf(table, plot),
	};
}
