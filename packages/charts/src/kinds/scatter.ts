import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Env, Header, Measure, Reference, ValueIn } from "../data/types";
import { bare, headerNodes, roomy as plotFits } from "../layout/frame";
import { leftLine, leftOf } from "../marks/more";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import {
	chosenOf,
	cleaned,
	cornerCounts,
	type ScatterPoint as Given,
	type Placed,
	type ScatterCorners,
	type ScatterNamed,
} from "./scatter-data";
import type { ScatterFit } from "./scatter-fit";
import { layoutOf } from "./scatter-layout";
import {
	axisNames,
	cornerNodes,
	dotNodes,
	fitNodes,
	gridNodes,
	nameNodes,
	notesOf,
	type PanelsAt,
	panelNodes,
	type ScatterAt,
} from "./scatter-marks";
import { naturalOf, panelsLeft, panelsOf } from "./scatter-panels";
import { describeScatter, fitNote, linkSaid, stopOf } from "./scatter-words";

// A scatter: one dot per thing, placed by two measures, so a reader sees how they move
// together and which things stand apart. Dots are never moved to make room; their names are,
// and a name with no free spot around its dot is left out. By default only the notable dots
// are named: the extremes on each axis and the largest. It may name the plot's four corners,
// draw a point as its picture, and draw a fit through its points: a fit follows colour, one
// through every point or one through each group told apart, and is drawn only through enough
// points to carry it. Asked for panels, it draws each group in a small plot of its own, all on
// the same two axes.

export type { ScatterCorners, ScatterNamed } from "./scatter-data";
export type { ScatterFit } from "./scatter-fit";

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
	/**
	 * What the plot's four corners are called, written in small grey words inside them, behind
	 * the dots. With exactly one level on each axis (`references`), the two lines part the plot
	 * in four and the summary counts the points in each named corner; with fewer or more, the
	 * names are of the plot's own corners and nothing is counted.
	 */
	corners?: ScatterCorners;
	/**
	 * A straight line by least squares, or a smooth fit (a straight line fitted locally at each
	 * place). Points in no groups have one fit, in ink; where groups are told apart by colour,
	 * each has its own, in its colour, and no line runs through them all. A fit runs only across
	 * its own points, and only through enough of them: ten for a line, fifty for a smooth fit.
	 * What was fitted, and why any points were not, is written under the chart (`Scene.footnote`).
	 */
	fit?: ScatterFit;
	/**
	 * A small panel for each group, all on the same two axes, each named over its plot with how
	 * many points it holds, the points in no group in a last panel. The panels wear the chart's
	 * one colour. With `fit`, each panel has its own, and a line's r is written beside the
	 * panel's name. The chart asks for the height its panels need (`Scene.natural`). Points in
	 * no groups at all are drawn as one plot.
	 */
	panels?: boolean;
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
	corners: true,
	fit: true,
	panels: true,
});

/** The fits a scatter draws: any other is refused by name. */
const FITS: readonly ScatterFit[] = ["line", "smooth"];

function fittedSentence(
	fits: Parameters<typeof fitNote>[0],
	link: string | undefined,
	options: ScatterOptions,
	env: Env,
) {
	const note = fitNote(fits, { kind: options.fit, x: options.x, env });
	if (note === undefined || options.fit !== "line" || !fits.some((fit) => fit.path !== undefined))
		return note;
	return [link, note].filter(Boolean).join(". ");
}

/** A scatter in one plot: its dots, and over them its fits and names. */
function drawn(all: readonly Placed[], given: number, options: ScatterOptions, env: Env): Scene {
	const layout = layoutOf(all, options, env);
	// With no point to place, or no room across or down, the chart is its header and its words,
	// and says only what it was given: not that dots it did not draw are sized.
	const roomy = all.length > 0 && plotFits(layout.plot);
	// The measure the dots' sizes show: one decision for the summary and the pointer alike.
	const size = layout.sized ? options.size : undefined;
	const corners = cornerCounts(all, options.corners, options.references);
	const link = linkSaid(all, { x: options.x, y: options.y, env });
	const summary = describeScatter(
		{ points: all, given, groups: layout.groups.length, corners },
		{ x: options.x, y: options.y, size, shown: roomy ? all.length : 0, env },
		link,
	);
	if (!roomy) return bare(env, options, summary);
	const own = seriesPaint(options.slot ?? 0);
	const at: ScatterAt = { groups: layout.groups, own, env };
	const notes = notesOf(layout, { rule: options, env });
	const chosen = chosenOf(all, options.named ?? "notable");
	const footnote = fittedSentence(layout.fits, link, options, env);
	const words = { ...at, x: options.x, y: options.y, size, pictured: layout.pictured };
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary,
		...(footnote === undefined ? {} : { footnote }),
		nodes: [
			...headerNodes(env, options),
			...(layout.legend?.nodes ?? []),
			...gridNodes(layout, { rule: options, env }),
			...axisNames(layout, { rule: options, env }),
			...cornerNodes(layout.corners),
			...notes.lines,
			...dotNodes(layout.dots, at),
			...fitNodes(layout.fits, layout),
			...notes.names,
			...nameNodes(layout, { chosen, taken: notes.taken, env }),
		],
		hover: { snap: "nearest", stops: layout.dots.map((dot) => stopOf(dot, words)) },
	};
}

/** A scene with the height it asks for, when it asks for one. */
const asking = (scene: Scene, natural: number | undefined): Scene =>
	natural === undefined ? scene : { ...scene, natural };

/**
 * A scatter in small panels, one for each group: the panels wear the chart's one colour, since
 * each is named, and a fit in a panel is in ink. It asks for the height its panels need
 * (`Scene.natural`); asked only for that (`Env.sizing`), it answers with its header and the
 * height, and places no panel.
 */
function panelled(all: readonly Placed[], given: number, options: ScatterOptions, env: Env): Scene {
	if (env.sizing === true) return asking(bare(env, options, ""), naturalOf(all, options, env));
	const layout = panelsOf(all, options, env);
	const { panels } = layout;
	const size = layout.look.sized ? options.size : undefined;
	const summary = describeScatter(
		{
			points: all,
			given,
			groups: 0,
			corners: cornerCounts(all, options.corners, options.references),
			panels: { all: layout.sets.length, shown: panels.length },
		},
		{ x: options.x, y: options.y, size, shown: panels.length, env },
	);
	if (panels.length === 0) return asking(bare(env, options, summary), layout.natural);
	const at: PanelsAt = {
		groups: [],
		own: seriesPaint(options.slot ?? 0),
		env,
		rule: options,
		xAxis: layout.xAxis,
		yAxis: layout.yAxis,
		chosen: chosenOf(all, options.named ?? "notable"),
	};
	const words = { ...at, x: options.x, y: options.y, size, pictured: layout.look.pictured };
	const left = panelsLeft(layout, env);
	const footnote = fitNote(layout.fits, {
		kind: options.fit,
		x: options.x,
		env,
		overPanels: layout.heads.aside === "all",
	});
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		...(layout.natural === undefined ? {} : { natural: layout.natural }),
		summary,
		...(footnote === undefined ? {} : { footnote }),
		...leftOf(left),
		nodes: [
			...headerNodes(env, options),
			...axisNames({ plot: { ...layout.room, x: layout.plot.x, width: layout.plot.width } }, at),
			...panels.flatMap((panel) => panelNodes(panel, at)),
			...leftLine(left, { y: layout.moreY, width: env.width, env }),
		],
		hover: {
			snap: "nearest",
			stops: panels.flatMap((panel) =>
				panel.dots.map((dot) => stopOf(dot, { ...words, note: panel.name })),
			),
		},
	};
}

/** A scatter of things by two measures, optionally sized by a third and coloured by group. */
export function scatterChart(
	points: readonly ScatterPoint[],
	options: ScatterOptions,
	env: Env,
): Scene {
	checkInput({ what: "points", data: points }, options, env, {
		known: KEYS,
		needs: ["x", "y"],
		choices: { fit: FITS },
		axes: true,
	});
	const all = cleaned(points);
	// Points in no groups have nothing to part into panels: they are one plot.
	const panels = options.panels === true && all.some((point) => point.group !== undefined);
	return panels
		? panelled(all, points.length, options, env)
		: drawn(all, points.length, options, env);
}
