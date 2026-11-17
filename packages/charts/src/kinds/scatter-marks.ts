import type { Env, Header } from "../data/types";
import { headerHeight } from "../layout/frame";
import { placeLabels } from "../layout/place-labels";
import { type Legend, legend } from "../marks/legend";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, SURFACE, TYPE } from "../theme";
import type { Group, ScatterPoint } from "./scatter-dots";

// A scatter's own marks: its dots, the names beside the dots chosen to be named, and the legend
// that names the groups when there is more than one.

/** A dot ready to draw: its point and place in the data, where it sits, its radius and colour. */
export type Dot = {
	point: ScatterPoint;
	index: number;
	x: number;
	y: number;
	r: number;
	color: Paint;
};

const LABEL_FONT = { size: TYPE.tick };
const OPACITY = 0.85;
/** A name is never wider than this share of the plot. */
const WIDEST = 0.4;

/** The legend over the plot, only when the dots fall into more than one group. */
export function groupLegend(
	groups: readonly Group[],
	at: { header: Header; env: Env },
): Legend | undefined {
	const { env } = at;
	if (groups.length < 2) return undefined;
	const items = groups.map((g) => ({
		key: g.name,
		label: fitText(g.name, env.width - 14, { size: TYPE.label }, env.measure),
		color: g.color,
	}));
	return legend(items, {
		x: 0,
		y: headerHeight(at.header),
		width: env.width,
		measure: env.measure,
	});
}

/** Dots, largest drawn first so the small ones stay on top and can be reached. */
export function dotNodes(dots: readonly Dot[]): SceneNode[] {
	return dots
		.toSorted((a, b) => b.r - a.r || a.index - b.index)
		.map((dot) => ({
			kind: "circle",
			part: "dot",
			key: String(dot.index),
			cx: dot.x,
			cy: dot.y,
			r: dot.r,
			fill: dot.color,
			stroke: SURFACE,
			strokeWidth: 1,
			opacity: OPACITY,
		}));
}

/**
 * The names of the chosen dots, each beside its dot where a spot is free, most important first.
 * No name covers any dot, another name, or a box already `taken`.
 */
export function nameNodes(
	dots: readonly Dot[],
	at: { chosen: readonly number[]; plot: Box; taken: readonly Box[]; env: Env },
): SceneNode[] {
	const { env, plot } = at;
	const chosen = at.chosen.flatMap((i) => dots[i] ?? []);
	const widest = Math.max(40, plot.width * WIDEST);
	const texts = chosen.map((dot) => fitText(dot.point.label, widest, LABEL_FONT, env.measure));
	const wanted = chosen.map((dot, i) => ({
		x: dot.x,
		y: dot.y,
		r: dot.r + 1,
		width: env.measure(texts[i] ?? "", LABEL_FONT),
		height: LABEL_FONT.size + 2,
	}));
	const points = dots.map((dot) => ({ x: dot.x, y: dot.y, r: dot.r + 1 }));
	const placed = placeLabels(wanted, plot, { points, taken: at.taken });
	return placed.flatMap((spot, i): SceneNode[] =>
		spot === undefined
			? []
			: [
					{
						kind: "text",
						part: "point-label",
						...spot,
						text: texts[i] ?? "",
						size: LABEL_FONT.size,
						fill: INK,
						baseline: "middle",
						halo: true,
					},
				],
	);
}
