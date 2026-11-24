import type { Env, Measure } from "../data/types";
import type { Circle } from "../layout/boxes";
import { type PlacedLabel, placeLabels } from "../layout/place-labels";
import { dotReach } from "../marks/dot";
import { type Marked, marked, type NoteRoom, uprightNotes } from "../marks/notes";
import type { Place, ValueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import { fitted, type TextMeasurer } from "../text/measure";
import { MARK, TEXT } from "../theme";
import { LANE } from "./swarm-bands";
import { endsOf, type Placed, type SwarmRow } from "./swarm-data";
import type { SwarmLayout } from "./swarm-layout";
import { lifted } from "./swarm-leaders";
import { colorOf, type SwarmAt } from "./swarm-marks";
import type { SwarmDot } from "./swarm-place";

// What a swarm writes among its dots: each row's median, a dashed grey upright line through its
// pile named in its lane ("median 4.2h", in the short form the axis writes, unless that reads as
// another row's median), as every kind marks a value it is read against; every row's median is
// named, or none is, and none is when the rows gave up their lanes so each point keeps its own
// dot (the line under the plot then says what the lines are); and the names of the dots asked
// for (those in focus, and the ends of each row when asked), each beside its dot where a spot is
// free of every dot and every word, by the rule every name beside a dot is placed by. A name
// with no free spot is left out: its stop still says it.

/** Fewer points than this have no median worth a line: two are their own middle. */
const FEWEST = 3;
/** A name is never wider than this share of the plot, nor narrower than this. */
const WIDEST = 0.4;
const NARROWEST = 40;
/** The box a name takes beside its dot: its text and a pixel of air above and below, as the scatter's. */
const NAME_BOX = TEXT.name.size + 2;

/** The circle no word may reach into: the dot and the half of its stroke outside it. */
const clearOf = (one: SwarmDot): Circle => ({
	x: one.x,
	y: one.y,
	r: dotReach(one.r, one.hollow),
});

/** The dots of a row drawn, by its slot. */
const dotsIn = (slot: number, at: { layout: Pick<SwarmLayout, "dots"> }) =>
	at.layout.dots.filter((one) => one.slot === slot);

/** The rows that have a median line: three points or more. */
export const withMedian = (rows: readonly SwarmRow[]) =>
	rows.filter((row) => row.points.length >= FEWEST);

/** What a row's median is written with: the rows drawn, the axis, and the measure. */
type Medians = { kept: readonly SwarmRow[]; axis: ValueAxis; measure: Measure };

/**
 * How a row's median is written: short, as the axis writes its numbers ("$20.4K" for
 * "$20,361.50"), unless that is no shorter, or reads the same as another row's median that is
 * not the same when written in full.
 */
function medianText({ kept, axis, measure }: Medians): (value: number) => string {
	const short = (value: number) => {
		const tick = measure.tick(value, axis.unit);
		const full = measure.text(value);
		return tick.length < full.length ? tick : full;
	};
	const medians = withMedian(kept).map((row) => row.median);
	return (value) => {
		const text = short(value);
		const alike = medians.some(
			(other) => short(other) === text && measure.text(other) !== measure.text(value),
		);
		return alike ? measure.text(value) : text;
	};
}

/** Each row's median as an upright note over the plot's width, its words in a lane over it. */
function notesOf(row: SwarmRow, at: Medians & { x: Place; label: string }, room: NoteRoom) {
	return uprightNotes(
		[{ value: row.median, label: at.label }],
		{ place: at.x, text: medianText(at) },
		room,
	);
}

/**
 * Whether there is a median to write and every row's can be written over its line, its value at
 * the least, in the plot's width: else no row keeps a lane for its words.
 */
export function mediansWritable(
	at: Medians & { x: Place; label: string },
	room: { plot: Box; measure: TextMeasurer },
): boolean {
	const rows = withMedian(at.kept);
	return (
		rows.length > 0 &&
		rows.every((row) =>
			notesOf(row, at, { ...room, lane: LANE }).every((note) => note.spots.length > 0),
		)
	);
}

/** What the medians are written from: the rows, their piles, lanes and dots, and the words. */
export type MedianAt = {
	layout: Pick<SwarmLayout, "kept" | "piles" | "lane" | "axis" | "x" | "dots">;
	env: Pick<Env, "measure">;
	measure: Measure;
	words: { swarm: { median: string } };
};

/**
 * Each row's median line through its pile, named in its lane where its words are clear of every
 * dot and of each other. With no lanes, or when any row's words find no place, no row's median
 * is named: the summary says each instead.
 */
export function medianNotes(at: MedianAt): Marked {
	const { layout, env } = at;
	const all: Marked = { lines: [], names: [], taken: [] };
	const medians = { ...layout, measure: at.measure, label: at.words.swarm.median };
	for (const [slot, row] of layout.kept.entries()) {
		const pile = layout.piles[slot];
		if (pile === undefined || row.points.length < FEWEST) continue;
		const room = {
			plot: pile,
			lane: layout.lane,
			measure: env.measure,
			dots: dotsIn(slot, at).map((one) => clearOf(one)),
			taken: all.taken,
		};
		const notes = notesOf(row, medians, room).map((note) =>
			layout.lane > 0 ? note : { ...note, spots: [] },
		);
		const done = marked(notes, room);
		all.lines.push(...done.lines);
		all.names.push(...done.names);
		all.taken = done.taken;
	}
	return all.names.length === all.lines.length ? all : { ...all, names: [], taken: [] };
}

/** The points named in a row: those in focus, then its ends when asked, each once. */
function chosenIn(points: readonly Placed[], at: SwarmAt & { ends: readonly Placed[] }) {
	const focused = at.focus === undefined ? [] : points.filter((p) => at.focus?.has(p.key) === true);
	return [...new Set([...focused, ...at.ends])];
}

/** The box a name placed beside its dot takes, from where its text is set. */
function boxOf(spot: PlacedLabel, size: { width: number; height: number }): Box {
	const shift = { start: 0, middle: size.width / 2, end: size.width }[spot.anchor];
	return { x: spot.x - shift, y: spot.y - size.height / 2, ...size };
}

/** A name's text node, keyed as its dot, set where its spot says. */
const nameNode = (
	one: SwarmDot,
	text: { text: string; full?: string },
	spot: PlacedLabel,
): SceneNode => ({
	kind: "text",
	part: "name",
	key: one.key,
	...spot,
	...text,
	...TEXT.name,
	baseline: "middle",
	halo: true,
});

/** The thin line from a buried dot to its name over or under the pile, in the dot's colour. */
const leaderNode = (one: SwarmDot, ends: { y1: number; y2: number }, at: SwarmAt): SceneNode => ({
	kind: "line",
	part: "leader",
	key: one.key,
	x1: one.x,
	x2: one.x,
	...ends,
	stroke: colorOf(one, at),
	opacity: MARK.faint,
});

/** The dots of a row to name, each its point's own dot (never a handful), and their names cut to a width. */
function wantedIn(slot: number, at: SwarmAt & { ends: boolean }) {
	const { layout, env } = at;
	const row = layout.kept[slot];
	const dots = dotsIn(slot, at);
	const byPoint = new Map(
		dots.flatMap((one): [Placed, SwarmDot][] =>
			one.points.length === 1 ? [[one.first, one]] : [],
		),
	);
	const ends = at.ends && row !== undefined ? endsOf(row) : [];
	const chosen = chosenIn(row?.points ?? [], { ...at, ends }).flatMap((p) => {
		const one = byPoint.get(p);
		return one === undefined || p.label === "" ? [] : [one];
	});
	const widest = Math.max(NARROWEST, layout.plot.width * WIDEST);
	return chosen.map((one) => {
		const text = fitted(one.first.label, widest, TEXT.name, env.measure);
		return { one, text, size: { width: env.measure(text.text, TEXT.name), height: NAME_BOX } };
	});
}

/**
 * A row's named dots: each beside its dot where a spot is free, keyed as its dot; else over or
 * under the pile with a leader to it; else left out.
 */
function rowLabels(
	slot: number,
	at: SwarmAt & { ends: boolean; taken: readonly Box[] },
): SceneNode[] {
	const { layout, env } = at;
	const band = layout.bands[slot];
	if (band === undefined) return [];
	const wanted = wantedIn(slot, at);
	const circles = dotsIn(slot, at).map((one) => clearOf(one));
	const bounds = { ...band, x: layout.frame.left, width: env.width - layout.frame.left };
	const spots = placeLabels(
		wanted.map((w) => ({ ...clearOf(w.one), ...w.size })),
		bounds,
		{ dots: circles, taken: at.taken },
	);
	const taken = [
		...at.taken,
		...wanted.flatMap((w, i) => {
			const spot = spots[i];
			return spot === undefined ? [] : [boxOf(spot, w.size)];
		}),
	];
	return wanted.flatMap((w, i): SceneNode[] => {
		const spot = spots[i];
		if (spot !== undefined) return [nameNode(w.one, w.text, spot)];
		const found = lifted(clearOf(w.one), w.size, { bounds, taken, dots: circles });
		if (found === undefined) return [];
		taken.push(found.box);
		const set = { x: found.x, y: found.box.y + found.box.height / 2, anchor: found.anchor };
		return [leaderNode(w.one, found.leader, at), nameNode(w.one, w.text, set)];
	});
}

/** The names of the dots asked for, row by row, clear of the medians' words. */
export function dotNames(at: SwarmAt & { ends: boolean; taken: readonly Box[] }): SceneNode[] {
	return at.layout.kept.flatMap((_row, slot) => rowLabels(slot, at));
}
