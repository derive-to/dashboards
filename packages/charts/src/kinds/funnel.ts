import { max } from "d3-array";
import { drawable } from "../data/clean";
import { ENGLISH, type Env, type Header, type Measure } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import type { Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { MUTED, seriesPaint, TYPE } from "../theme";
import { describeFunnel, flowOf } from "./funnel-flow";
import {
	type FunnelLayout,
	type FunnelStep,
	middle,
	type RowPlace,
	rowNodes,
	stepNodes,
	stopOf,
} from "./funnel-rows";

// A funnel as honest lengths: one bar per step, every bar starting at the same edge, its length
// the step's value on a scale from zero to the first step. Behind each bar, a pale bar as long
// as the step before it, so what this step lost is the pale remainder. Between two rows, the
// share that went on; the step that loses the most is marked, in colour and in words. When the
// steps do not all fit, the last ones are left out and a line under the rest says how many.

export type { FunnelStep } from "./funnel-rows";

export type FunnelOptions = Header & {
	measure: Measure;
	/** The palette place of the bars' colour. */
	slot?: number;
};

const NAME = { size: TYPE.label };
const VALUE = { size: TYPE.value, weight: 500 };
const MORE = { size: TYPE.tick };
/** A row is this tall at most and at least; below `TALKS` the gap holds no conversion. */
const PITCH = { most: 56, least: 20 };
const TALKS = 26;
const SOURCE_ROOM = 22;
/** The bars keep at least this much width, whatever room the numbers ask for. */
const PLOT = 40;

/** The widest of some texts in a font; no spread, so any number of rows is safe. */
const widest = (texts: readonly string[], font: { size: number; weight?: number }, env: Env) =>
	max(texts, (t) => env.measure(t, font)) ?? 0;

function layoutOf(steps: readonly FunnelStep[], options: FunnelOptions, env: Env): FunnelLayout {
	const values = steps.flatMap((s) => (s.value === null ? [] : [Math.max(0, s.value)]));
	const names = Math.min(
		env.width * 0.34,
		Math.ceil(
			widest(
				steps.map((s) => s.label),
				NAME,
				env,
			),
		),
	);
	const room = Math.ceil(
		widest(
			values.map((v) => options.measure.text(v)),
			VALUE,
			env,
		),
	);
	const from = names + 12;
	// The numbers never squeeze the bars under `PLOT`: a number with no room is left out instead.
	const to = Math.max(from + 1, env.width - Math.min(room, env.width - from - PLOT - 8) - 8);
	// The scale runs to the largest step; a later step larger than the first still fits.
	const base = (max(values) ?? 0) || 1;
	const top = headerHeight(options);
	const height = env.height - top - (options.source === undefined ? 0 : SOURCE_ROOM);
	const pitch = Math.max(PITCH.least, Math.min(PITCH.most, height / Math.max(1, steps.length)));
	const talks = pitch >= TALKS;
	return {
		names,
		from,
		to,
		pitch,
		top,
		talks,
		thick: Math.max(6, Math.min(24, pitch - (talks ? 18 : 8))),
		fit: Math.max(0, Math.floor(height / pitch)),
		x: (value) => from + (Math.max(0, value) / base) * (to - from),
	};
}

/** The line under the last row drawn that says how many steps there was no room for. */
function moreLine(
	left: number,
	at: { layout: FunnelLayout; shown: number; env: Env },
): SceneNode[] {
	// With no room for a single row there is no room for the line either.
	if (left <= 0 || at.layout.fit < 1) return [];
	const words = at.env.words ?? ENGLISH;
	return [
		{
			kind: "text",
			part: "more",
			x: 0,
			y: middle(at.layout, at.shown),
			text: fitText(words.more(left), at.env.width, MORE, at.env.measure),
			size: TYPE.tick,
			fill: MUTED,
			baseline: "middle",
		},
	];
}

/** A funnel of steps in order, each read against the first and the one before it. */
export function funnelChart(given: readonly FunnelStep[], options: FunnelOptions, env: Env): Scene {
	const steps = given.map((s) => ({ label: s.label, value: drawable(s.value) }));
	const layout = layoutOf(steps, options, env);
	// When the steps do not all fit, the last line says how many are left out.
	const count = steps.length <= layout.fit ? steps.length : Math.max(0, layout.fit - 1);
	const shown = steps.slice(0, count);
	const flow = flowOf(steps.map((s) => s.value));
	const at: RowPlace = {
		layout,
		flow,
		color: seriesPaint(options.slot ?? 0),
		measure: options.measure,
		env,
		words: env.words ?? ENGLISH,
	};
	return {
		width: env.width,
		height: env.height,
		plot: {
			x: layout.from,
			y: layout.top,
			width: layout.to - layout.from,
			height: Math.max(1, shown.length * layout.pitch),
		},
		summary: describeFunnel(
			steps.map((s) => s.label),
			flow,
			{ what: options.measure.label, locale: env.locale, shown: count },
		),
		nodes: [
			...headerNodes(env, options),
			...shown.flatMap((step, i) => [...stepNodes(i, at), ...rowNodes(step, i, at)]),
			...moreLine(steps.length - count, { layout, shown: count, env }),
		],
		hover: { snap: "y", stops: shown.map((step, i) => stopOf(step, i, at)) },
	};
}
