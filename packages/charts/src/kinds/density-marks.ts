import { type Band, countReads } from "../data/bands";
import type { Percent } from "../data/format";
import { pairKey } from "../data/rows";
import type { Env, Measure, Reference } from "../data/types";
import type { AllWords } from "../data/words";
import { zeroLine } from "../marks/axes";
import { areaPath, linePath } from "../marks/lines";
import { alongLine, type Marked, marked, type NoteRoom, uprightNotes } from "../marks/notes";
import { xGrid } from "../marks/x-axis";
import type { Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { MARK, OTHER, PALETTE, paintAt, paintsOf, SPACE, seriesPaint, TEXT } from "../theme";
import { FEWEST, type Group, type Read } from "./density-data";
import { curveOf, type DensityLayout, nameOf } from "./density-layout";

// A density chart's marks: each group's curve, a smooth line through its share in each band
// over a pale fill of its own colour (the largest three groups'; past three a fill tells
// nothing apart), the fills under every line; the bands' edges numbered along the foot, on the
// line the shares stand on; each group's median and each cut-off a host names, as upright
// dashed grey lines named over the plot; the legend; and the line of small words under the
// numbers. The line never bulges past the shares it passes through, so no peak or dip is drawn
// that no band has.

/** What a density chart's marks and words are drawn with. */
export type DensityAt = {
	layout: DensityLayout;
	measure: Measure;
	/** Each group's colour, by its place. */
	paints: readonly Paint[];
	/** Whether the groups have names: one group of points in none is the chart itself. */
	grouped: boolean;
	/** How many points given had no value. */
	missing: number;
	/** The chart's one percent writer. */
	percent: Percent;
	words: AllWords;
	env: Env;
};

/**
 * Each group's colour. Where the points ask for a palette place, by the rule a chart's series
 * take theirs by; else palette places in the order given, counted on from the chart's own
 * (`slot`). Past the palette's six, and for the points in no group among groups that have names,
 * the quiet grey.
 */
export function groupPaints(read: Read, slot: number): Paint[] {
	const quiet = (group: Group) => (!group.named && read.grouped) || group.place >= PALETTE;
	if (read.groups.some((group) => group.slot !== undefined))
		return paintsOf(
			read.groups.map((group) => ({
				...(group.slot === undefined ? {} : { slot: group.slot }),
				other: quiet(group),
			})),
		);
	return read.groups.map((group) => (quiet(group) ? OTHER : seriesPaint(slot + group.place)));
}

/** A group's colour: its place's. */
export const colorOf = (group: Group, at: Pick<DensityAt, "paints">): Paint =>
	paintAt(at.paints, group.place);

/** A band's identity, on its stop: its two edges, which no two bands share. */
export const bandKey = (band: Band) => pairKey(String(band.from), String(band.to));

/** The groups that have a curve, each with the points it passes through. */
const curvesOf = (layout: DensityLayout) =>
	layout.spread.groups.flatMap((group) =>
		group.curved ? [{ group, points: curveOf(group, layout) }] : [],
	);

/** The curves: every fill first, then every line, so no line lies under another group's fill. */
function curveNodes(at: DensityAt): SceneNode[] {
	const { layout } = at;
	const foot = layout.plot.y + layout.plot.height;
	const curves = curvesOf(layout);
	return [
		...curves.flatMap(({ group, points }): SceneNode[] =>
			group.filled
				? [
						{
							kind: "path",
							part: "wash",
							key: group.key,
							d: areaPath(points, foot, "smooth"),
							fill: colorOf(group, at),
							opacity: MARK.wash,
						},
					]
				: [],
		),
		...curves.map(
			({ group, points }): SceneNode => ({
				kind: "path",
				part: "line",
				key: group.key,
				d: linePath(points, "smooth"),
				stroke: colorOf(group, at),
				strokeWidth: MARK.line,
			}),
		),
	];
}

/**
 * How the medians are written over their lines, every one in one form: short, as the axis
 * writes its numbers ("$20.4K" for "$20,361.50"), when that is shorter for some median and
 * reads no two medians alike that differ when written in full; else in full.
 */
function medianText(medians: readonly number[], measure: Measure): (value: number) => string {
	const short = (value: number) => measure.tick(value);
	const shorter = medians.some((value) => short(value).length < measure.text(value).length);
	const alike = medians.some((value) =>
		medians.some(
			(other) => short(other) === short(value) && measure.text(other) !== measure.text(value),
		),
	);
	return shorter && !alike ? short : measure.text;
}

/**
 * What each group's median line is named, at its value: its group (a long name cut as its
 * legend's is) and the word for a median, or the word alone for points in no group; and the
 * whole of the name with the value, where the group's name was cut.
 */
function mediansOf(at: DensityAt) {
	const { layout, words } = at;
	// Left to right: where two names would meet, the left one keeps the top line and the right
	// one goes under it, so the right one's line stops short of the left one's words.
	const valued = layout.spread.groups
		.flatMap((group) => (group.median === undefined ? [] : [{ group, value: group.median }]))
		.toSorted((a, b) => a.value - b.value || a.group.place - b.group.place);
	const text = medianText(
		valued.map((one) => one.value),
		at.measure,
	);
	return valued.map(({ group, value }) => {
		const name = nameOf(group, at);
		const label = (said: string) => (at.grouped ? words.density.median(said) : words.swarm.median);
		return {
			value,
			label: label(name.text),
			text: text(value),
			full: name.full === undefined ? undefined : `${label(name.full)} ${text(value)}`,
		};
	});
}

/** The places down an upright line at some place across, from the top of the names' lane to the foot. */
const downLine = (x: number, layout: DensityLayout) =>
	alongLine([
		{ x, y: layout.plot.y - layout.lane },
		{ x, y: layout.plot.y + layout.plot.height },
	]);

/**
 * The cut-offs a host names and each group's median: upright dashed lines, named over the plot
 * in its lane, or under it inside the plot, clear of each other and, where they can be, of the
 * curves and of one another's lines. A cut-off's name with no free place is left out and its
 * line stays. The medians are named every one, or none is drawn: a dashed line with no name
 * does not say whose middle it is, and the summary says each.
 */
function noteMarks(at: DensityAt, references: readonly Reference[] | undefined): Marked {
	const { layout, env } = at;
	const plain: NoteRoom = {
		plot: layout.plot,
		measure: env.measure,
		lane: layout.lane,
		sides: { min: 0, max: env.width },
	};
	const owed = mediansOf(at);
	const cutNotes = uprightNotes(
		references ?? [],
		{ place: layout.x, text: at.measure.text },
		plain,
	);
	const midNotes = owed.flatMap((one) =>
		uprightNotes([one], { place: layout.x, text: () => one.text }, plain),
	);
	const room: NoteRoom = {
		...plain,
		lines: [
			...curvesOf(layout).flatMap((curve) => alongLine(curve.points)),
			...[...cutNotes, ...midNotes].flatMap((note) => downLine(note.at, layout)),
		],
	};
	const cuts = marked(cutNotes, room);
	const medians = marked(midNotes, { ...room, taken: cuts.taken });
	if (medians.names.length < owed.length) return cuts;
	const names = medians.names.map((name, i) => {
		const full = owed[i]?.full;
		return full === undefined ? name : { ...name, full };
	});
	return {
		lines: [...cuts.lines, ...medians.lines],
		names: [...cuts.names, ...names],
		taken: medians.taken,
	};
}

/**
 * The bands' edges numbered along the foot with a hairline up from each, and zero standing
 * upright under the curves where the run of values crosses it, as in any chart whose values run
 * along the bottom.
 */
function axisNodes(at: DensityAt): SceneNode[] {
	const { layout, env } = at;
	const { plot, axis, x } = layout;
	const crosses = !layout.spread.point && axis.min < 0 && axis.max > 0;
	return [
		...xGrid(axis, {
			plot,
			place: x,
			reads: at.measure,
			measure: env.measure,
			min: 0,
			max: env.width,
		}),
		...(crosses ? zeroLine(axis, { plot, place: x, upright: true }) : []),
	];
}

/** The foot every share stands on: no share's line, drawn over the curves that run along it. */
const footLine = (layout: DensityLayout): SceneNode[] =>
	zeroLine({ min: 0, max: 1 }, { plot: layout.plot, place: layout.y });

/**
 * The groups with too few values for a curve, each by name with its count ("Trial (8)"); points
 * in no group, with no name to go by, as their count ("12 points").
 */
function fewNamed(at: Pick<DensityAt, "layout" | "grouped" | "words" | "env">): string[] {
	const count = countReads(at.env);
	return at.layout.spread.groups
		.filter((group) => group.values.length < FEWEST)
		.map((group) => {
			const held = count.text(group.values.length);
			return at.grouped ? `${group.label} (${held})` : `${held} ${at.words.swarm.unit}`;
		});
}

/**
 * What the line under the numbers may say at the left, longest first: which groups have too few
 * values for a curve, every one by name or the first with the rest counted, then how many points
 * had no value; then each alone. Its words are whole or not written: the summary says both.
 */
function footSaid(at: DensityAt): string[] {
	const { words } = at;
	const few = fewNamed(at);
	const tooFew = (named: number) =>
		few.length === 0 ? [] : [words.density.tooFew(few.slice(0, named), few.length - named)];
	const missing = at.missing > 0 ? [words.swarm.noValue(at.missing)] : [];
	const ways = [
		[...tooFew(few.length), ...missing],
		[...tooFew(1), ...missing],
		tooFew(few.length),
		tooFew(1),
		missing,
	];
	return ways.map((way) => way.join(" · ")).filter((way) => way !== "");
}

/** The line under the edges' numbers: its words at the left as they fit whole, the measure's name at the right. */
function footNodes(at: DensityAt): SceneNode[] {
	const { layout, env } = at;
	const right = layout.plot.x + layout.plot.width;
	const name = fitted(at.measure.label, right, TEXT.tick, env.measure);
	const room = right - env.measure(name.text, TEXT.tick) - SPACE.ticks;
	const said = footSaid(at).find((way) => env.measure(way, TEXT.tick) <= room);
	const words: SceneNode[] =
		said === undefined
			? []
			: [
					{
						kind: "text",
						part: "more",
						x: 0,
						y: layout.footY,
						text: said,
						...TEXT.tick,
						baseline: "hanging",
					},
				];
	return [
		...words,
		{
			kind: "text",
			part: "axis-name",
			x: right,
			y: layout.footY,
			...TEXT.tick,
			baseline: "hanging",
			anchor: "end",
			...name,
		},
	];
}

/**
 * Every mark of a density chart, in drawing order: the edges' hairlines and numbers, the curves,
 * the foot, the cut-offs and the medians, the legend, and the line under the numbers.
 */
export function densityNodes(
	at: DensityAt,
	references: readonly Reference[] | undefined,
): SceneNode[] {
	const notes = noteMarks(at, references);
	return [
		...axisNodes(at),
		...curveNodes(at),
		...footLine(at.layout),
		...notes.lines,
		...notes.names,
		...(at.layout.legend?.nodes ?? []),
		...footNodes(at),
	];
}
