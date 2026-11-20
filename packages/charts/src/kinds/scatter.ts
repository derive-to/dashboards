import { checkInput } from "../data/clean";
import type { Env, Header, Measure, Reference } from "../data/types";
import { bare, headerNodes, roomy as plotFits } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { chosenOf, cleaned, type ScatterNamed, type ScatterPoint } from "./scatter-data";
import { layoutOf } from "./scatter-layout";
import {
	axisNames,
	dotNodes,
	gridNodes,
	nameNodes,
	notesOf,
	type ScatterAt,
} from "./scatter-marks";
import { describeScatter, stopOf } from "./scatter-words";

// A scatter: one dot per thing, placed by two measures, so a reader sees how they move
// together and which things stand apart. Dots are never moved to make room; their names are,
// and a name with no free spot around its dot is left out. By default only the notable dots
// are named: the extremes on each axis and the largest.

export type { ScatterNamed, ScatterPoint } from "./scatter-data";

export type ScatterOptions = Header & {
	x: Measure;
	y: Measure;
	/** A dot's area shows this measure, from each point's `size`, when the plot is tall enough. */
	size?: Measure;
	/** Which dots are named: the notable ones (the default), all of them, or those listed by key. */
	named?: ScatterNamed;
	/** Medians, averages or goals on either axis, drawn as dashed grey lines. */
	references?: { x?: readonly Reference[]; y?: readonly Reference[] };
	/** The palette place of the chart's own colour: every dot's when they fall into no groups. */
	slot?: number;
};

/** A scatter of things by two measures, optionally sized by a third and coloured by group. */
export function scatterChart(
	points: readonly ScatterPoint[],
	options: ScatterOptions,
	env: Env,
): Scene {
	checkInput({ what: "points", data: points }, options, env, ["x", "y"]);
	const all = cleaned(points);
	const layout = layoutOf(all, options, env);
	// With no point to place, or no room across or down, the chart is its header and its words,
	// and says only what it was given: not that dots it did not draw are sized.
	const roomy = all.length > 0 && plotFits(layout.plot);
	// The measure the dots' sizes show: one decision for the summary and the pointer alike.
	const size = layout.sized ? options.size : undefined;
	const summary = describeScatter(
		{ points: all, given: points.length, groups: layout.groups.length },
		{ x: options.x, y: options.y, size, shown: roomy ? all.length : 0 },
	);
	if (!roomy) return bare(env, options, summary);
	const own = seriesPaint(options.slot ?? 0);
	const at: ScatterAt = { groups: layout.groups, own, env };
	const notes = notesOf(layout, { rule: options, env });
	const chosen = chosenOf(all, options.named ?? "notable");
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary,
		nodes: [
			...headerNodes(env, options),
			...(layout.legend?.nodes ?? []),
			...gridNodes(layout, { rule: options, env }),
			...axisNames(layout, { rule: options, env }),
			...notes.lines,
			...dotNodes(layout.dots, at),
			...notes.names,
			...nameNodes(layout, { chosen, taken: notes.taken, env }),
		],
		hover: {
			snap: "nearest",
			stops: layout.dots.map((dot) => stopOf(dot, { ...at, x: options.x, y: options.y, size })),
		},
	};
}
