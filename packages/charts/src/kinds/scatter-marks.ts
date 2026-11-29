import { pairKey } from "../data/rows";
import type { Env } from "../data/types";
import { placeLabels } from "../layout/place-labels";
import { valueGrid, X_ROOM, zeroLine } from "../marks/axes";
import { shapesFor } from "../marks/budget";
import { dot } from "../marks/dot";
import { levelNotes, type Marked, marked, type Note, uprightNotes } from "../marks/notes";
import { xGrid } from "../marks/x-axis";
import type { Place, ValueAxis } from "../scale/value";
import { pathRound } from "../scene/markup";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitOrNone, fitted, wholeOf } from "../text/measure";
import { INK, LINE, MARK, OTHER, SURFACE, TEXT } from "../theme";
import { PICTURE } from "./scatter-data";
import type { Fitted } from "./scatter-fit";
import {
	type CornerWord,
	clearOf,
	type Group,
	NAME_ROOM,
	type ScatterDot,
	type ScatterLayout,
	type ScatterRule,
} from "./scatter-layout";
import type { ScatterPanel } from "./scatter-panels";

// A scatter's own marks: its dots, each in its group's colour (hollow for a size it lacks, and
// under its picture where it is drawn as one), the names beside the dots chosen to be named, the
// reference lines and their names, the words in the plot's corners, the fits, both axes'
// hairlines and numbers, and the names of the two axes. The legend of the groups is the shared one, placed with the plot.

/** What a scatter's marks are drawn with: the groups' colours, and the chart's own. */
export type ScatterAt = {
	groups: readonly Group[];
	/** The chart's own colour: every dot's when they fall into no groups. */
	own: Paint;
	env: Env;
};

/**
 * Dots are drawn a little see-through, so where many overlap the pile reads darker than one dot.
 * The scatter's own: no other kind draws dots that may lie on top of each other.
 */
const SEE_THROUGH = 0.85;
/** A name is never wider than this share of the plot, nor narrower than this. */
const WIDEST = 0.4;
const NARROWEST = 40;
/**
 * The box a name takes beside its dot: its text and a pixel of air above and below. Not a line
 * of names (`LINE.name`): a name stands alone, and a tight box lets names sit among close dots.
 */
const NAME_BOX = TEXT.name.size + 2;

/** A point's colour: its group's, grey when it has none among groups, or the chart's own. */
export function colorOf(point: ScatterDot["point"], at: Pick<ScatterAt, "groups" | "own">): Paint {
	if (at.groups.length === 0) return at.own;
	return at.groups.find((g) => g.name === point.group)?.color ?? OTHER;
}

/** Both axes' hairlines and numbers, and the zero line of each axis that crosses zero. */
export function gridNodes(layout: ScatterLayout, at: { rule: ScatterRule; env: Env }): SceneNode[] {
	const { plot, x, y } = layout;
	const { rule, env } = at;
	return [
		...valueGrid(layout.yAxis, { plot, place: y, reads: rule.y }),
		...xGrid(layout.xAxis, {
			plot,
			place: x,
			reads: rule.x,
			measure: env.measure,
			min: 0,
			max: env.width,
		}),
		...zeroLine(layout.yAxis, { plot, place: y }),
		...zeroLine(layout.xAxis, { plot, place: x, upright: true }),
	];
}

/**
 * The two axes' names, flat: y's over the plot at the left, x's under the plot at the right.
 * Over and under the room its panels share, for a scatter in panels.
 */
export function axisNames(
	layout: Pick<ScatterLayout, "plot">,
	at: { rule: ScatterRule; env: Env },
): SceneNode[] {
	const { plot } = layout;
	const { env, rule } = at;
	const right = plot.x + plot.width;
	const name = (text: string, place: { x: number; y: number; anchor: "start" | "end" }) => ({
		kind: "text" as const,
		part: "axis-name" as const,
		...fitted(text, place.anchor === "end" ? right : env.width, TEXT.tick, env.measure),
		...TEXT.tick,
		baseline: "hanging" as const,
		...place,
	});
	return [
		name(rule.y.label, { x: 0, y: plot.y - NAME_ROOM, anchor: "start" }),
		name(rule.x.label, { x: right, y: plot.y + plot.height + X_ROOM + 1, anchor: "end" }),
	];
}

/** Some lines with their names left out or not: a line that is not named here still stands. */
const named = (notes: readonly Note[], here: boolean): readonly Note[] =>
	here ? notes : notes.map((note) => ({ ...note, spots: [] }));

/**
 * The reference lines of both axes, their names clear of every dot, of the corners' words and
 * of each other. A plot beside others that share its scales names a line only where it names
 * the scale (`names`): the level lines where it writes y's numbers, the upright ones where it
 * writes x's. Left out, it names them all.
 */
export function notesOf(
	layout: Pick<ScatterLayout, "plot" | "x" | "y" | "dots" | "corners">,
	at: { rule: ScatterRule; env: Env; names?: { levels: boolean; uprights: boolean } },
): Marked {
	const { plot } = layout;
	const { rule, env } = at;
	const refs = rule.references ?? {};
	const room = {
		plot,
		measure: env.measure,
		dots: layout.dots.map((d) => clearOf(d)),
		taken: layout.corners.map((word) => word.box),
	};
	const levels = levelNotes(refs.y ?? [], { place: layout.y, text: rule.y.text }, room);
	const uprights = uprightNotes(refs.x ?? [], { place: layout.x, text: rule.x.text }, room);
	return marked(
		[...named(levels, at.names?.levels ?? true), ...named(uprights, at.names?.uprights ?? true)],
		room,
	);
}

/**
 * The corners' words, in small grey words inside the plot's corners: drawn before the dots, so
 * a dot in a corner lies over its word and not under it.
 */
export const cornerNodes = (words: readonly CornerWord[]): SceneNode[] =>
	words.map((word) => ({
		kind: "text",
		part: "axis-name",
		x: word.x,
		y: word.box.y + word.box.height / 2,
		text: word.text,
		...(word.full === undefined ? {} : { full: word.full }),
		...TEXT.tick,
		anchor: word.anchor,
		baseline: "middle",
		halo: true,
	}));

/**
 * A fit's colour: ink through every point; among groups told apart, its group's, and the quiet
 * grey for the points in no group, as their dots are.
 */
export function fitColor(fit: Fitted, at: Pick<ScatterAt, "groups">): Paint {
	if (at.groups.length === 0) return INK;
	return at.groups.find((g) => g.name === fit.set.group)?.color ?? OTHER;
}

/** The key of a set's fit: written in two parts, so it reads as no point's key. */
export const fitKey = (fit: Fitted) => pairKey("fit", fit.set.key);

/**
 * The fits, each a line through its places from its first point's x to its last's, over the
 * dots: on a wider line of the surface, so a fit in its group's colour is told from a cloud of
 * dots in that colour.
 */
export function fitNodes(
	fits: readonly Fitted[],
	at: Pick<ScatterAt, "groups"> & { x: Place; y: Place },
): SceneNode[] {
	return fits.flatMap((one): SceneNode[] => {
		if (one.path === undefined) return [];
		const d = one.path
			.map((p, i) => `${i === 0 ? "M" : "L"}${pathRound(at.x(p.x))},${pathRound(at.y(p.y))}`)
			.join("");
		return [
			{ kind: "path", part: "line", d, stroke: SURFACE, strokeWidth: MARK.line + 2 * MARK.ring },
			{
				kind: "path",
				part: "line",
				key: fitKey(one),
				d,
				stroke: fitColor(one, at),
				strokeWidth: MARK.line,
			},
		];
	});
}

/**
 * The dots drawn, each with how many it stands for. Past the mark budget, dots of one look
 * (colour, size to the pixel, hollow or not) in one square are drawn as one, the square a pixel
 * and doubling until they fit: they lie on top of each other already.
 */
function piled(dots: readonly ScatterDot[], at: ScatterAt) {
	let drawn = dots.map((one) => ({ dot: one, count: 1 }));
	const across = Math.max(at.env.width, at.env.height);
	for (let square = 1; drawn.length > shapesFor(at.env.width) && square < across; square *= 2) {
		const spots = new Map<string, { dot: ScatterDot; count: number }>();
		for (const d of dots) {
			// Numbers and a flag first, the colour last: no two looks write alike.
			const look = [Math.floor(d.x / square), Math.floor(d.y / square), Math.round(d.r), d.hollow];
			const spot = `${look.join(" ")} ${colorOf(d.point, at)}`;
			const known = spots.get(spot);
			if (known === undefined) spots.set(spot, { dot: d, count: 1 });
			else known.count += 1;
		}
		drawn = [...spots.values()];
	}
	return drawn;
}

/**
 * A point's picture, over its dot: a circle about the dot's middle, keyed as the dot. The dot
 * under it is a hairline wider, which is the picture's ring in the point's colour, and is what
 * is left where the picture does not load. None over a pile, which stands for several points.
 */
function pictureNodes(one: ScatterDot, count: number): SceneNode[] {
	if (one.image === undefined || count > 1) return [];
	return [
		{
			kind: "image",
			part: "dot",
			key: one.key,
			href: one.image,
			x: one.x - PICTURE / 2,
			y: one.y - PICTURE / 2,
			width: PICTURE,
			height: PICTURE,
			round: PICTURE / 2,
		},
	];
}

/**
 * Dots, largest drawn first so the small ones stay on top and can be reached; a dot with no size
 * in a sized chart hollow, ringed in its colour; a pile drawn as one as dark as the pile; and a
 * point drawn as its picture, the picture right over its own dot.
 */
export function dotNodes(dots: readonly ScatterDot[], at: ScatterAt): SceneNode[] {
	const ordered = dots.toSorted((a, b) => b.r - a.r || a.index - b.index);
	return piled(ordered, at).flatMap(({ dot: first, count }) => [
		dot({
			x: first.x,
			y: first.y,
			r: first.r,
			color: colorOf(first.point, at),
			hollow: first.hollow,
			part: "dot",
			key: first.key,
			opacity: 1 - (1 - SEE_THROUGH) ** count,
		}),
		...pictureNodes(first, count),
	]);
}

/**
 * The names of the chosen dots, each beside its dot where a spot is free, most important first,
 * and keyed as its dot. No name covers any dot, another name, or a box already `taken`, and
 * none is set nearer another dot than its own.
 */
export function nameNodes(
	layout: Pick<ScatterLayout, "dots" | "plot">,
	at: { chosen: readonly number[]; taken: readonly Box[]; env: Env },
): SceneNode[] {
	const { env } = at;
	const { dots, plot } = layout;
	const chosen = at.chosen.flatMap((i) => dots[i] ?? []);
	const widest = Math.max(NARROWEST, plot.width * WIDEST);
	const texts = chosen.map((d) => fitted(d.point.label, widest, TEXT.name, env.measure));
	const wanted = chosen.map((d, i) => ({
		...clearOf(d),
		width: env.measure(texts[i]?.text ?? "", TEXT.name),
		height: NAME_BOX,
	}));
	const spots = placeLabels(wanted, plot, { dots: dots.map((d) => clearOf(d)), taken: at.taken });
	return chosen.flatMap((d, i): SceneNode[] => {
		const spot = spots[i];
		return spot === undefined
			? []
			: [
					{
						kind: "text",
						part: "name",
						key: d.key,
						...spot,
						...(texts[i] ?? { text: "" }),
						...TEXT.name,
						baseline: "middle",
						halo: true,
					},
				];
	});
}

/**
 * What every panel of a scatter in panels is drawn with: the two axes they all share, and the
 * dots chosen to be named, by their places among the points.
 */
export type PanelsAt = ScatterAt & {
	rule: ScatterRule;
	xAxis: ValueAxis;
	yAxis: ValueAxis;
	chosen: readonly number[];
};

/**
 * A panel's head: its name at the left, cut only when wider than the panel, and what stands
 * beside it in small grey words (how many points, and its line's r): at the right on a head of
 * one line, under the name on a head of two.
 */
function headNodes(panel: ScatterPanel, env: Env): SceneNode[] {
	const { head } = panel;
	const fit = { width: head.width, font: TEXT.name, measure: env.measure };
	const name = panel.name === "" ? undefined : fitOrNone(panel.name, fit);
	const beside =
		head.height > LINE.name
			? { x: head.x, y: head.y + LINE.name, anchor: "start" as const }
			: { x: head.x + head.width, y: head.y, anchor: "end" as const };
	return [
		...(name === undefined
			? []
			: [
					{
						kind: "text" as const,
						part: "name" as const,
						key: panel.set.key,
						x: head.x,
						y: head.y,
						text: name,
						...wholeOf(name, panel.name),
						...TEXT.name,
						baseline: "hanging" as const,
					},
				]),
		...(panel.aside === undefined
			? []
			: [
					{
						kind: "text" as const,
						part: "size" as const,
						text: panel.aside,
						...TEXT.tick,
						...beside,
						baseline: "hanging" as const,
					},
				]),
	];
}

/** The dots of a panel chosen to be named, by their places among the panel's own. */
function chosenIn(panel: ScatterPanel, chosen: readonly number[]): number[] {
	const own = new Map(panel.dots.map((one, place) => [one.index, place]));
	return chosen.flatMap((index) => own.get(index) ?? []);
}

/**
 * A panel: its grid (with y's numbers in the left column and x's under the lowest panels), its
 * levels, its dots, its fit, the names of its dots and its head. All of it is one group, keyed
 * by the panel's set of points, so what belongs to one panel can be told from the next panel's.
 * A level is named where its scale is.
 */
export function panelNodes(panel: ScatterPanel, at: PanelsAt): SceneNode[] {
	const { plot, x, y, cell } = panel;
	const { rule, env } = at;
	const own = { plot, x, y, dots: panel.dots, corners: panel.corners };
	const notes = notesOf(own, { rule, env, names: { levels: panel.ticks, uprights: panel.under } });
	const across = { plot, place: x, reads: rule.x, measure: env.measure };
	const uprights = xGrid(at.xAxis, { ...across, min: cell.x, max: cell.x + cell.width });
	const children: SceneNode[] = [
		...valueGrid(at.yAxis, { plot, place: y, reads: rule.y, numbers: panel.ticks }),
		...uprights.filter((node) => panel.under || node.kind !== "text"),
		...zeroLine(at.yAxis, { plot, place: y }),
		...zeroLine(at.xAxis, { plot, place: x, upright: true }),
		...cornerNodes(panel.corners),
		...notes.lines,
		...dotNodes(panel.dots, at),
		...fitNodes(panel.fit === undefined ? [] : [panel.fit], { groups: at.groups, x, y }),
		...notes.names,
		...nameNodes(own, { chosen: chosenIn(panel, at.chosen), taken: notes.taken, env }),
		...headNodes(panel, env),
	];
	return [{ kind: "group", part: "series", key: panel.set.key, children }];
}
