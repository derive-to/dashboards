import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Env, Header, Measure, Reference, ValueIn } from "../data/types";
import { bare, headerNodes, roomy as plotFits } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { chosenOf, cleaned, type ScatterPoint as Given, type ScatterNamed } from "./scatter-data";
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

export type { ScatterNamed } from "./scatter-data";

/** A point of a scatter as a host gives it: each value a number, decimal text, or null. */
export type ScatterPoint<V extends ValueIn = ValueIn> = Given<V>;

export type ScatterOptions = Header & {
	x: Measure;
	y: Measure;
	/**
	 * The measure each point's `size` is in, shown when the plot is tall enough: a dot's area is
	 * in proportion to its size from zero up to the largest size, which is drawn widest, and a
	 * dot is never smaller than a pointer can find, so the smallest sizes may share the least.
	 * No size is capped: one very large size draws the rest small, as the data says. A point
	 * with no size, or one below zero, is a hollow dot, and the summary says which.
	 */
	size?: Measure;
	/** Which dots are named: the notable ones (the default), all of them, or those listed by key. */
	named?: ScatterNamed;
	/** Medians, averages or goals on either axis, drawn as dashed grey lines. */
	references?: { x?: readonly Reference[]; y?: readonly Reference[] };
	/** The palette place of the chart's own colour: every dot's when they fall into no groups. */
	slot?: number;
};

/** The keys scatterChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<ScatterOptions>({
	...HEADER,
	x: true,
	y: true,
	size: true,
	named: true,
	references: true,
	slot: true,
});

/** A scatter of things by two measures, optionally sized by a third and coloured by group. */
export function scatterChart(
	points: readonly ScatterPoint[],
	options: ScatterOptions,
	env: Env,
): Scene {
	checkInput({ what: "points", data: points }, options, env, { known: KEYS, needs: ["x", "y"] });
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
