import type { Env, Scene, SceneNode } from "../src/index";
import type { WaterfallStep } from "../src/kinds/waterfall";
import { BAD, GOOD, MUTED } from "../src/theme";
import { overlap, rectBoxes, textBoxes } from "./text-boxes";

// What the waterfall's laws read off a scene, and what they work out apart from the chart's own
// code: the running total, where each bar should start, its colour, and which rows are drawn.

/** A value as the chart must read it: one that is not finite is missing. */
export const clean = (v: number | null) => (v === null || !Number.isFinite(v) ? null : v);

/** The steps with every value that is not finite written as a missing one. */
export const missing = (steps: readonly WaterfallStep[]) =>
	steps.map((s) => ({ ...s, value: clean(s.value) }));

export const bars = (nodes: readonly SceneNode[]) =>
	nodes.flatMap((n) =>
		n.kind === "rect" && (n.part === "total" || n.part === "change") ? [n] : [],
	);

/** The texts of a part, in drawing order. */
const texts = (scene: Scene, part: string) =>
	scene.nodes.flatMap((n) => (n.kind === "text" && n.part === part ? [n] : []));

/** The places in the data of the rows drawn, by their names' keys. */
export const drawnRows = (scene: Scene) => texts(scene, "name").map((n) => Number(n.key));

/**
 * The running total before and after each step, worked out here apart from the chart's own: a
 * missing value changes nothing, a total sets the running total, a change moves it.
 */
function walk(steps: readonly WaterfallStep[]) {
	const after: number[] = [];
	for (const s of steps) {
		const running = after.at(-1) ?? 0;
		const v = clean(s.value);
		after.push(v === null ? running : s.kind === "total" ? v : running + v);
	}
	const before = steps.map((s, i) => (s.kind === "total" ? 0 : (after[i - 1] ?? 0)));
	return { before, after };
}

/** Where a bar's data end is in pixels, by which way it runs. */
const dataEnd = (bar: { x: number; width: number }, from: number, to: number) =>
	to > from ? bar.x + bar.width : bar.x;

/** A step's change, when it is a change with a value. */
const changeOf = (s: WaterfallStep | undefined) =>
	s === undefined || s.kind === "total" ? null : clean(s.value);

/**
 * For each change drawn right under the bar of the step before it, both longer than their least
 * width: how far its start is from where the bar before it ends.
 */
export function seams(scene: Scene, steps: readonly WaterfallStep[]): number[] {
	const drawn = new Map(bars(scene.nodes).map((b) => [Number(b.key), b]));
	const { before, after } = walk(steps);
	return [...drawn].flatMap(([i, bar]) => {
		const value = changeOf(steps[i]);
		const prior = drawn.get(i - 1);
		if (value === null || prior === undefined || Math.min(bar.width, prior.width) <= 1) return [];
		const start = value > 0 ? bar.x : bar.x + bar.width;
		return [Math.abs(start - dataEnd(prior, before[i - 1] ?? 0, after[i - 1] ?? 0))];
	});
}

/** Each bar's pixels per unit, for bars longer than their least width. */
function scales(scene: Scene, steps: readonly WaterfallStep[]): number[] {
	const { before, after } = walk(steps);
	return bars(scene.nodes).flatMap((bar) => {
		const i = Number(bar.key);
		const span = Math.abs((after[i] ?? 0) - (before[i] ?? 0));
		const scale = bar.width / span;
		// A span so small that pixels per unit overflow has no scale to compare.
		return bar.width > 1.5 && span > 1e-9 * Math.abs(after[i] ?? 0) && Number.isFinite(scale)
			? [scale]
			: [];
	});
}

/** How far each bar's pixels per unit is from the first bar's. */
export const spread = (scene: Scene, steps: readonly WaterfallStep[]) => {
	const per = scales(scene, steps);
	return per.map((scale) => Math.abs(scale - (per[0] ?? scale)) / scale);
};

/** The colour a step's bar should wear, by its kind, its sign and the measure's `better`. */
function wanted(s: WaterfallStep | undefined, better: "up" | "down" | undefined) {
	if (s === undefined || s.kind === "total" || s.value === 0) return MUTED;
	return (s.value ?? 0) > 0 === (better !== "down") ? GOOD : BAD;
}

/** Every bar whose colour is not the one its step should wear. */
export const miscoloured = (
	scene: Scene,
	steps: readonly WaterfallStep[],
	better?: "up" | "down",
) => bars(scene.nodes).filter((bar) => bar.fill !== wanted(steps[Number(bar.key)], better));

/** The rows that should be drawn when so many rows are drawn: the first, and a closing total. */
export function firstThatFit(steps: readonly WaterfallStep[], count: number): number[] {
	const closes = steps.at(-1)?.kind === "total" && count < steps.length && count > 0;
	const head = Array.from({ length: closes ? count - 1 : count }, (_v, i) => i);
	return closes ? [...head, steps.length - 1] : head;
}

/** Whether a hairline runs across the line that counts the rows left out. */
export const joinsAcrossGap = (scene: Scene) => {
	const more = texts(scene, "more")[0];
	return scene.nodes.some(
		(n) =>
			more !== undefined &&
			n.kind === "line" &&
			n.part === "join" &&
			Math.min(n.y1, n.y2) < more.y &&
			Math.max(n.y1, n.y2) > more.y,
	);
};

/** Whether the rows left out are counted in words and in the summary. */
export function counted(scene: Scene, steps: readonly WaterfallStep[]): boolean {
	const shown = drawnRows(scene).length;
	const hidden = steps.length - shown;
	const more = texts(scene, "more").map((t) => t.text);
	if (hidden === 0) return more.length === 0;
	const summary = scene.summary.includes(`${String(shown)} of ${String(steps.length)} shown`);
	// A picture with no room for a row has none for the line either; the summary still counts.
	if (shown === 0 && more.length === 0) return summary;
	return summary && more.length === 1 && more[0] === `and ${String(hidden)} more`;
}

/** Every value written over a bar of the scene. */
export const valuesOnBars = (scene: Scene, env: Env) => {
	const all = [...rectBoxes(scene, "total"), ...rectBoxes(scene, "change")];
	return textBoxes(scene, env.measure)
		.filter((t) => t.part === "value" && all.some((bar) => overlap(t.box, bar)))
		.map((t) => t.text);
};
