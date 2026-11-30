import type { Named, Part, Scene, SceneNode, TextMeasurer, TextNode } from "../src/index";
import { keyOf } from "../src/index";
import { runsOf } from "./scene-data";

// What the laws ask of any scene, whatever chart made it: where each mark and each text is, so a
// law can say that nothing is drawn outside the picture and that no two texts overlap. These are
// worked out from the scene alone, never with the layout's own code, so a law is not judged by
// what it tests.

export type Bounds = { left: number; top: number; right: number; bottom: number };

/** Every node of a scene, groups opened. */
export const flat = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((node) => (node.kind === "group" ? flat(node.children) : [node]));

/** The box of a path made of moves, lines and curves: every point its numbers name. */
export function pathBounds(d: string): Bounds[] {
	const points = runsOf(d).flatMap((run) => run.every);
	if (points.length === 0) return [];
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	return [
		{
			left: Math.min(...xs),
			right: Math.max(...xs),
			top: Math.min(...ys),
			bottom: Math.max(...ys),
		},
	];
}

/** A text's width as the layout measured it: each run at its own weight. */
function textWidth(node: TextNode, measure: TextMeasurer): number {
	const font = (weight: number | undefined) => ({
		size: node.size,
		...(weight === undefined ? {} : { weight }),
	});
	if (node.runs === undefined) return measure(node.text, font(node.weight));
	return node.runs.reduce(
		(sum, run) => sum + measure(run.text, font(run.weight ?? node.weight)),
		0,
	);
}

/** Where a text or a label is set: a point, and how its box hangs from it across and down. */
export type Anchor = {
	x: number;
	y: number;
	anchor?: "start" | "middle" | "end";
	baseline?: "alphabetic" | "middle" | "hanging";
};

/**
 * The box of a given size set at a point, by the rule every text is set by: from its left
 * edge, its middle or its right edge across; from its baseline (the box above it), its middle,
 * or its top down.
 */
export function anchored(at: Anchor, size: { width: number; height: number }): Bounds {
	const { width, height } = size;
	const left = { start: at.x, middle: at.x - width / 2, end: at.x - width }[at.anchor ?? "start"];
	const top = { alphabetic: at.y - height, middle: at.y - height / 2, hanging: at.y }[
		at.baseline ?? "alphabetic"
	];
	return { left, right: left + width, top, bottom: top + height };
}

/** A text's box, by its anchor and baseline. */
export const textBounds = (node: TextNode, measure: TextMeasurer): Bounds =>
	anchored(node, { width: textWidth(node, measure), height: node.size });

/** The box of a mark that is not a group. */
function boundsOf(node: Exclude<SceneNode, { kind: "group" }>, measure: TextMeasurer): Bounds[] {
	switch (node.kind) {
		case "rect":
		case "image":
			return [
				{ left: node.x, top: node.y, right: node.x + node.width, bottom: node.y + node.height },
			];
		case "circle": {
			// A circle's stroke is centred on its edge: half of it lies outside.
			const reach = node.r + (node.stroke === undefined ? 0 : (node.strokeWidth ?? 1) / 2);
			const { cx, cy } = node;
			return [{ left: cx - reach, right: cx + reach, top: cy - reach, bottom: cy + reach }];
		}
		case "line":
			return [
				{
					left: Math.min(node.x1, node.x2),
					right: Math.max(node.x1, node.x2),
					top: Math.min(node.y1, node.y2),
					bottom: Math.max(node.y1, node.y2),
				},
			];
		case "path":
			return pathBounds(node.d);
		case "text":
			return [textBounds(node, measure)];
	}
}

/** Every mark's box in a scene; a group's children, whatever it is cut to. */
export const allBounds = (scene: Scene, measure: TextMeasurer) =>
	flat(scene.nodes).flatMap((node) => (node.kind === "group" ? [] : boundsOf(node, measure)));

/** The boxes of a scene's texts, each with its part and its words. */
export const textBoxes = (scene: Scene, measure: TextMeasurer) =>
	flat(scene.nodes)
		.filter((n): n is TextNode => n.kind === "text")
		.map((n) => ({ part: n.part ?? "", text: n.text, box: textBounds(n, measure) }));

/** Whether two boxes share more than a hair of area. */
export const overlap = (a: Bounds, b: Bounds, hair = 0.5) =>
	a.left < b.right - hair &&
	b.left < a.right - hair &&
	a.top < b.bottom - hair &&
	b.top < a.bottom - hair;

/**
 * Whether a box reaches outside a frame given by its corner and size, past a slack on every
 * side; a box with a side that is no number is outside too.
 */
export const outsideOf = (
	box: Bounds,
	frame: { x: number; y: number; width: number; height: number },
	slack: number,
) =>
	!(
		box.left >= frame.x - slack &&
		box.top >= frame.y - slack &&
		box.right <= frame.x + frame.width + slack &&
		box.bottom <= frame.y + frame.height + slack
	);

/** A box given by its corner and size, as bounds. */
export const asBounds = (box: { x: number; y: number; width: number; height: number }): Bounds => ({
	left: box.x,
	top: box.y,
	right: box.x + box.width,
	bottom: box.y + box.height,
});

/** Whether bounds reach into a circle: the circle's centre is nearer than its radius to them. */
export function reaches(bounds: Bounds, circle: { x: number; y: number; r: number }): boolean {
	const across = Math.max(bounds.left - circle.x, 0, circle.x - bounds.right);
	const down = Math.max(bounds.top - circle.y, 0, circle.y - bounds.bottom);
	return Math.hypot(across, down) < circle.r;
}

/** Every pair of texts whose boxes overlap, by their words. */
export function overlappingTexts(scene: Scene, measure: TextMeasurer): string[] {
	const boxes = textBoxes(scene, measure);
	return boxes.flatMap((a, i) =>
		boxes.slice(i + 1).flatMap((b) => (overlap(a.box, b.box) ? [`${a.text} / ${b.text}`] : [])),
	);
}

/** The width, height and radius of every mark that has one: none may be below zero. */
export function sizes(scene: Scene): number[] {
	return flat(scene.nodes).flatMap((node) => {
		if (node.kind === "rect") return [node.width, node.height];
		return node.kind === "circle" ? [node.r] : [];
	});
}

/** Every number a scene holds, anywhere in it. */
export function numbersIn(value: unknown): number[] {
	if (typeof value === "number") return [value];
	if (Array.isArray(value)) return value.flatMap((entry) => numbersIn(entry));
	if (typeof value === "object" && value !== null)
		return Object.values(value).flatMap((entry) => numbersIn(entry));
	return [];
}

/** Every colour token a scene holds anywhere ("--dd-series-2"), on its marks and its stops alike. */
export function tokensIn(value: unknown): string[] {
	if (typeof value === "string") return value.startsWith("--") ? [value] : [];
	if (Array.isArray(value)) return value.flatMap((entry) => tokensIn(entry));
	if (typeof value === "object" && value !== null)
		return Object.values(value).flatMap((entry) => tokensIn(entry));
	return [];
}

/** Every node of a scene, each group and then what is in it. */
const every = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((node) => (node.kind === "group" ? [node, ...every(node.children)] : [node]));

/** The nodes of one part and one kind, groups opened. */
export const of = <K extends SceneNode["kind"]>(scene: Scene, part: Part, kind: K) =>
	every(scene.nodes).filter(
		(n): n is Extract<SceneNode, { kind: K }> => n.part === part && n.kind === kind,
	);

/**
 * How strong a mark's colour is laid: its tint's strength for a mark shaded by its value
 * (`TintFill`), else its opacity, full where none is set.
 */
export const strengthIn = (node: { fill?: unknown; opacity?: number }) =>
	typeof node.fill === "object" && node.fill !== null && "strength" in node.fill
		? Number(node.fill.strength)
		: (node.opacity ?? 1);

/** The words of every text of a part, in drawing order. */
export const texts = (scene: Scene, part: Part) => of(scene, part, "text").map((n) => n.text);

/**
 * A name as a line of words sets it among other words and numbers: apart, in an isolate of its
 * own (U+2068 to U+2069), so a name read right to left cannot move what is beside it. The laws'
 * names hold no marks of their own that open or close one.
 */
export const apart = (name: string) => `\u2068${name}\u2069`;

/**
 * The order `sort` keeps when it is given no rule: by the words `String` writes for each thing,
 * code unit by code unit. Two lists put in it are equal when they hold the same things.
 */
export function inSortOrder(a: unknown, b: unknown): number {
	const [x, y] = [String(a), String(b)];
	return x < y ? -1 : Number(x > y);
}

/** What a pointer finds on a scene, stop by stop; none for a scene with no hover. */
export const stopsOf = (scene: Scene) => scene.hover?.stops ?? [];

/** The keys of what a scene names as left out, each as often as it names it. */
export const leftKeys = (scene: Scene) => (scene.left ?? []).map((one) => one.key);

/** A sentence as a summary writes it: closed by a full stop, unless its last word (a host's own) ends in one. */
export const closed = (sentence: string) => (sentence.endsWith(".") ? sentence : `${sentence}.`);

/**
 * How many of something a summary says had no value: 1200 for "No value: 1,200 points.", none
 * when it does not say. Every kind says it this way, so every law reads it here; a chart of a
 * whole that writes shares says too that they leave it out ("No value, not in the shares: …").
 */
export function noValueSaid(summary: string, one: string, many = `${one}s`): number {
	const said = new RegExp(
		`No value(?:, not in the shares)?: (?<count>[\\d,]+) (?:${one}|${many})\\.`,
		"u",
	).exec(summary);
	return Number((said?.groups?.count ?? "0").replaceAll(",", ""));
}

/**
 * What a scene draws besides its header: each mark by its part (groups opened), and a "stop"
 * for each stop a pointer finds. A chart that is its header alone gives nothing.
 */
export function pastHeader(scene: Scene): string[] {
	const marks = flat(scene.nodes).flatMap((n) => (n.part === "header" ? [] : [n.part ?? n.kind]));
	return [...marks, ...stopsOf(scene).map(() => "stop")];
}

/**
 * What a scene draws besides its header and its words: nothing for a chart that is its header
 * alone, or its header and the one muted line that says why it draws nothing.
 */
export function pastWords(scene: Scene): string[] {
	const past = pastHeader(scene);
	return past.length === 1 && past[0] === "more" ? [] : past;
}

/**
 * Every thing given the reader's table does not carry exactly once: as a stop, as a row it
 * carries with no mark (`hover.unseen`), or held by Other, as the kind says (`held`). A chart
 * that is its header and its words says its things in its summary.
 */
export function readOnce<T extends Named>(
	scene: Scene,
	things: readonly T[],
	held: (thing: T, at: { stop: boolean; unseen: boolean }) => boolean,
): string[] {
	if (pastWords(scene).length === 0) return [];
	const stops = new Set(stopsOf(scene).map((stop) => stop.key));
	const unseen = new Set((scene.hover?.unseen ?? []).map((row) => row.key));
	return things.flatMap((thing) => {
		const key = keyOf(thing);
		const at = { stop: stops.has(key), unseen: unseen.has(key) };
		return [at.stop, at.unseen, held(thing, at)].filter(Boolean).length === 1 ? [] : [key];
	});
}
