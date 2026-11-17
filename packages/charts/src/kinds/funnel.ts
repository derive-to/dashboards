import type { Env, Header, Measure } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import type { HoverStop, Paint, Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { BAD, INK, MUTED, seriesPaint, TYPE } from "../theme";
import { describeFunnel, type FunnelFlow, flowOf, percentOf } from "./funnel-flow";

// A funnel as honest lengths: one bar per step, every bar starting at the same edge, its length
// the step's value on a scale from zero to the first step. Behind each bar, a pale bar as long
// as the step before it, so what this step lost is the pale remainder. Between two rows, the
// share that went on; the step that loses the most is marked, in colour and in words.

export type FunnelStep = { label: string; value: number | null };

export type FunnelOptions = Header & {
	measure: Measure;
	/** The palette place of the bars' colour. */
	slot?: number;
};

const NAME = { size: TYPE.label };
const VALUE = { size: TYPE.value, weight: 500 };
const SHARE = { size: TYPE.value };
const STEP = { size: TYPE.tick };
const LEAK = { size: TYPE.tick, weight: 600 };
/** A row is this tall at most and at least; below `TALKS` the gap holds no conversion. */
const PITCH = { most: 56, least: 20 };
const TALKS = 26;
const SOURCE_ROOM = 22;
/** How strong the pale bar of the step before is. */
const PALE = 0.2;

type Layout = {
	names: number;
	from: number;
	to: number;
	x: (value: number) => number;
	pitch: number;
	thick: number;
	top: number;
	fit: number;
	/** Whether the gaps between rows have room for the conversions. */
	talks: boolean;
};

function layoutOf(steps: readonly FunnelStep[], options: FunnelOptions, env: Env): Layout {
	const widest = (texts: readonly string[], font: { size: number; weight?: number }) =>
		Math.max(0, ...texts.map((t) => env.measure(t, font)));
	const values = steps.flatMap((s) => (s.value === null ? [] : [Math.max(0, s.value)]));
	const names = Math.min(
		env.width * 0.34,
		Math.ceil(
			widest(
				steps.map((s) => s.label),
				NAME,
			),
		),
	);
	const room = Math.ceil(
		widest(
			values.map((v) => options.measure.text(v)),
			VALUE,
		),
	);
	const from = names + 12;
	const to = Math.max(from + 1, env.width - room - 8);
	// The scale runs to the first step; a later step that is larger still fits.
	const base = Math.max(0, ...values) || 1;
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
		fit: Math.max(1, Math.floor(height / pitch)),
		x: (value) => from + (Math.max(0, value) / base) * (to - from),
	};
}

type RowPlace = {
	layout: Layout;
	flow: FunnelFlow;
	color: Paint;
	options: FunnelOptions;
	env: Env;
};

const middle = (layout: Layout, index: number) => layout.top + (index + 0.5) * layout.pitch;

/** One row: its name, the pale bar of the step before, its bar, its value and its share. */
function rowNodes(step: FunnelStep, index: number, at: RowPlace): SceneNode[] {
	const mid = middle(at.layout, index);
	const name: SceneNode = {
		kind: "text",
		part: "name",
		x: 0,
		y: mid,
		text: fitText(step.label, at.layout.names, NAME, at.env.measure),
		size: TYPE.label,
		fill: INK,
		baseline: "middle",
	};
	return step.value === null ? [name] : [name, ...barNodes(step.value, index, { ...at, mid })];
}

function barNodes(value: number, index: number, at: RowPlace & { mid: number }): SceneNode[] {
	const { layout, mid } = at;
	const before = at.flow.before[index] ?? null;
	const bar = (length: number, part: string) => ({
		kind: "rect" as const,
		part,
		x: layout.from,
		y: mid - layout.thick / 2,
		width: Math.max(1, layout.x(length) - layout.from),
		height: layout.thick,
		fill: at.color,
		radius: [0, 3, 3, 0] as const,
	});
	return [
		...(before === null ? [] : [{ ...bar(before, "lost"), opacity: PALE }]),
		{ ...bar(value, "bar"), key: String(index) },
		...labelNodes(value, index, at),
	];
}

/**
 * The value past the bar's end, then its share of the first step. Both sit in the pale
 * remainder when they fit there whole, else past it; the share is left out when it fits nowhere.
 */
function labelNodes(value: number, index: number, at: RowPlace & { mid: number }): SceneNode[] {
	const { env, layout } = at;
	const text = at.options.measure.text(value);
	const wide = env.measure(text, VALUE);
	const share = at.flow.share[index] ?? null;
	const said = share === null || index === 0 ? "" : `${percentOf(share, env.locale)} of all`;
	const both = said === "" ? wide : wide + 6 + env.measure(said, SHARE);
	const end = layout.x(value) + 7;
	const before = at.flow.before[index] ?? null;
	const pale = before === null ? end : Math.max(end, layout.x(before) + 7);
	// In the remainder, the text must end clear of the pale bar's end so it never straddles it.
	const inside = (width: number) => end + width <= (pale === end ? env.width : pale - 11);
	const tries = [
		{ x: end, share: true, ok: inside(both) },
		{ x: pale, share: true, ok: pale + both <= env.width },
		{ x: end, share: false, ok: inside(wide) },
		{ x: pale, share: false, ok: pale + wide <= env.width },
	];
	const place = tries.find((t) => t.ok);
	if (place === undefined) return [];
	const label = { kind: "text" as const, y: at.mid, size: TYPE.value, baseline: "middle" as const };
	const node: SceneNode = { ...label, part: "value", x: place.x, text, weight: 500, fill: INK };
	if (!place.share || said === "") return [node];
	return [node, { ...label, part: "share", x: place.x + wide + 6, text: said, fill: MUTED }];
}

/** The share that went on from the step before, on the line between two rows. */
function stepNodes(index: number, at: RowPlace): SceneNode[] {
	const rate = at.flow.rate[index] ?? null;
	if (rate === null || !at.layout.talks) return [];
	const leak = at.flow.leak === index;
	const font = leak ? LEAK : STEP;
	const plain = `↓ ${percentOf(rate, at.env.locale)} continue`;
	const room = at.env.width - at.layout.from;
	// The leak is said in words as well as colour, when the words fit.
	const tries = leak ? [`${plain} · largest drop`, plain] : [plain];
	const said = tries.find((t) => at.env.measure(t, font) <= room);
	if (said === undefined) return [];
	return [
		{
			kind: "text",
			part: leak ? "leak" : "step",
			x: at.layout.from,
			y: at.layout.top + index * at.layout.pitch,
			text: said,
			size: TYPE.tick,
			fill: leak ? BAD : MUTED,
			baseline: "middle",
			...(leak ? { weight: 600 } : {}),
		},
	];
}

/** What a pointer finds on a row: its value, read against the first step and the one before. */
function stopOf(step: FunnelStep, index: number, at: RowPlace): HoverStop {
	const { layout, flow, env } = at;
	const mid = middle(layout, index);
	const share = flow.share[index] ?? null;
	const rate = flow.rate[index] ?? null;
	const aside = [
		...(share === null || index === 0 ? [] : [`${percentOf(share, env.locale)} of the first step`]),
		...(rate === null ? [] : [`${percentOf(rate, env.locale)} of the step before`]),
	].join(", ");
	return {
		x: layout.from,
		y: mid,
		title: step.label,
		band: { x: 0, y: mid - layout.pitch / 2, width: env.width, height: layout.pitch },
		items:
			step.value === null
				? []
				: [
						{
							key: String(index),
							label: at.options.measure.label,
							value: at.options.measure.text(step.value),
							color: at.color,
							x: layout.x(step.value),
							y: mid,
							...(aside === "" ? {} : { aside }),
						},
					],
	};
}

/** A funnel of steps in order, each read against the first and the one before it. */
export function funnelChart(steps: readonly FunnelStep[], options: FunnelOptions, env: Env): Scene {
	const layout = layoutOf(steps, options, env);
	const shown = steps.slice(0, layout.fit);
	const flow = flowOf(steps.map((s) => s.value));
	const at: RowPlace = { layout, flow, color: seriesPaint(options.slot ?? 0), options, env };
	return {
		width: env.width,
		height: env.height,
		plot: {
			x: layout.from,
			y: layout.top,
			width: layout.to - layout.from,
			height: shown.length * layout.pitch,
		},
		summary: describeFunnel(
			steps.map((s) => s.label),
			flow,
			{ what: options.measure.label, locale: env.locale },
		),
		nodes: [
			...headerNodes(env, options),
			...shown.flatMap((step, i) => [...stepNodes(i, at), ...rowNodes(step, i, at)]),
		],
		hover: { snap: "y", stops: shown.map((step, i) => stopOf(step, i, at)) },
	};
}
