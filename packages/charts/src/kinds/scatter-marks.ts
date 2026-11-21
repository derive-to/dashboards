import type { Env } from "../data/types";
import { placeLabels } from "../layout/place-labels";
import { valueGrid, X_ROOM, zeroLine } from "../marks/axes";
import { shapesFor } from "../marks/budget";
import { dot } from "../marks/dot";
import { levelNotes, marked, uprightNotes } from "../marks/notes";
import { xGrid } from "../marks/x-axis";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { OTHER, TEXT } from "../theme";
import {
	clearOf,
	type Group,
	NAME_ROOM,
	type ScatterDot,
	type ScatterLayout,
	type ScatterRule,
} from "./scatter-layout";

// A scatter's own marks: its dots, each in its group's colour (hollow for a size it lacks), the
// names beside the dots chosen to be named, the reference lines and their names, both axes'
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

/** The two axes' names, flat: y's over the plot at the left, x's under the plot at the right. */
export function axisNames(layout: ScatterLayout, at: { rule: ScatterRule; env: Env }): SceneNode[] {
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

/** The reference lines of both axes, their names clear of every dot and of each other. */
export function notesOf(layout: ScatterLayout, at: { rule: ScatterRule; env: Env }) {
	const { plot } = layout;
	const { rule, env } = at;
	const refs = rule.references ?? {};
	const room = { plot, measure: env.measure, dots: layout.dots.map((d) => clearOf(d)) };
	return marked(
		[
			...levelNotes(refs.y ?? [], { place: layout.y, text: rule.y.text }, room),
			...uprightNotes(refs.x ?? [], { place: layout.x, text: rule.x.text }, room),
		],
		room,
	);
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
 * Dots, largest drawn first so the small ones stay on top and can be reached; a dot with no size
 * in a sized chart hollow, ringed in its colour; a pile drawn as one as dark as the pile.
 */
export function dotNodes(dots: readonly ScatterDot[], at: ScatterAt): SceneNode[] {
	const ordered = dots.toSorted((a, b) => b.r - a.r || a.index - b.index);
	return piled(ordered, at).map(({ dot: first, count }) =>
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
	);
}

/**
 * The names of the chosen dots, each beside its dot where a spot is free, most important first,
 * and keyed as its dot. No name covers any dot, another name, or a box already `taken`, and
 * none is set nearer another dot than its own.
 */
export function nameNodes(
	layout: ScatterLayout,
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
