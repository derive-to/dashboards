import type { Env, Measure, Words } from "../data/types";
import type { HoverStop, Paint, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { BAD, INK, MUTED, TYPE } from "../theme";
import { type FunnelFlow, percentOf } from "./funnel-flow";

// One funnel row's marks: its name, the pale bar of the step before, its bar, its value and its
// share; the conversion on the line above it; and what a pointer finds on it. The words drawn
// come from the host's `Words`, so a chart in another language says them in that language.

export type FunnelStep = { label: string; value: number | null };

const NAME = { size: TYPE.label };
const VALUE = { size: TYPE.value, weight: 500 };
const SHARE = { size: TYPE.value };
const STEP = { size: TYPE.tick };
const LEAK = { size: TYPE.tick, weight: 600 };
/** How strong the pale bar of the step before is. */
const PALE = 0.2;

/** Where the rows go: the names' width, the bars' ends, a value's place, and each row's size. */
export type FunnelLayout = {
	names: number;
	from: number;
	to: number;
	x: (value: number) => number;
	pitch: number;
	thick: number;
	top: number;
	/** How many rows fit, the line that counts the rest among them. */
	fit: number;
	/** Whether the gaps between rows have room for the conversions. */
	talks: boolean;
};

export type RowPlace = {
	layout: FunnelLayout;
	flow: FunnelFlow;
	color: Paint;
	measure: Measure;
	env: Env;
	words: Words;
};

/** The middle of the row at a place. */
export const middle = (layout: FunnelLayout, index: number) =>
	layout.top + (index + 0.5) * layout.pitch;

/** One row: its name, the pale bar of the step before, its bar, its value and its share. */
export function rowNodes(step: FunnelStep, index: number, at: RowPlace): SceneNode[] {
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
	const text = at.measure.text(value);
	const wide = env.measure(text, VALUE);
	const share = at.flow.share[index] ?? null;
	const said = share === null || index === 0 ? "" : at.words.ofAll(percentOf(share, env.locale));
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
export function stepNodes(index: number, at: RowPlace): SceneNode[] {
	const rate = at.flow.rate[index] ?? null;
	if (rate === null || !at.layout.talks) return [];
	const leak = at.flow.leak === index;
	const font = leak ? LEAK : STEP;
	const plain = at.words.continues(percentOf(rate, at.env.locale));
	const room = at.env.width - at.layout.from;
	// The leak is said in words as well as colour, when the words fit.
	const tries = leak ? [`${plain} · ${at.words.largestDrop}`, plain] : [plain];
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
export function stopOf(step: FunnelStep, index: number, at: RowPlace): HoverStop {
	const { layout, flow, env, words } = at;
	const mid = middle(layout, index);
	const share = flow.share[index] ?? null;
	const rate = flow.rate[index] ?? null;
	const aside = [
		...(share === null || index === 0 ? [] : [words.ofFirstStep(percentOf(share, env.locale))]),
		...(rate === null ? [] : [words.ofStepBefore(percentOf(rate, env.locale))]),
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
							label: at.measure.label,
							value: at.measure.text(step.value),
							color: at.color,
							x: layout.x(step.value),
							y: mid,
							...(aside === "" ? {} : { aside }),
						},
					],
	};
}
