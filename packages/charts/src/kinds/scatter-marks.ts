import { ENGLISH, type Env, type Header } from "../data/types";
import { headerHeight } from "../layout/frame";
import { placeLabels } from "../layout/place-labels";
import { type Legend, legend } from "../marks/legend";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, SURFACE, TYPE } from "../theme";
import type { Group, ScatterPoint } from "./scatter-dots";

// A scatter's own marks: its dots, the names beside the dots chosen to be named, and the legend
// that names the groups when there is more than one. The legend takes two rows at most, so many
// groups never squeeze the plot: names are cut short, and the groups that still do not fit are
// counted in a last entry, "and 4 more", with no swatch.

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
/** A group's name in the legend is never wider than this. */
const GROUP_NAME = 140;
/** The legend's rows at most, and the height one row takes. */
const ROWS = 2;
const LEGEND_LINE = 18;

/** The legend of the first `count` groups, and a last entry counting the rest when there are any. */
function legendOf(
	groups: readonly Group[],
	count: number,
	at: { header: Header; env: Env },
): Legend {
	const { env } = at;
	const items = groups.slice(0, count).map((g) => ({
		key: g.name,
		label: fitText(g.name, Math.min(GROUP_NAME, env.width - 14), { size: TYPE.label }, env.measure),
		color: g.color,
	}));
	const left = groups.length - count;
	const more = { key: "", label: (env.words ?? ENGLISH).more(left), color: SURFACE };
	const made = legend(left > 0 ? [...items, more] : items, {
		x: 0,
		y: headerHeight(at.header),
		width: env.width,
		measure: env.measure,
	});
	if (left === 0) return made;
	// The count has no swatch: its words move to where the swatch would be.
	const nodes = made.nodes.slice(0, -2);
	const words = made.nodes.at(-1);
	const moved = words?.kind === "text" ? [{ ...words, x: words.x - 14 }] : [];
	return { nodes: [...nodes, ...moved], height: made.height };
}

/** The legend over the plot, only when the dots fall into more than one group; two rows at most. */
export function groupLegend(
	groups: readonly Group[],
	at: { header: Header; env: Env },
): Legend | undefined {
	if (groups.length < 2) return undefined;
	const most = ROWS * LEGEND_LINE;
	for (let count = groups.length; count > 0; count--) {
		const made = legendOf(groups, count, at);
		if (made.height <= most + LEGEND_LINE / 2) return made;
	}
	return legendOf(groups, 0, at);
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
