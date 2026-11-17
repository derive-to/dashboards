import type { Scene, SceneNode, TextMeasurer, TextNode } from "../src/index";

// What the laws ask of any scene, whatever chart made it: where each mark is, so a law can say
// that nothing is drawn outside the picture.

export type Bounds = { left: number; top: number; right: number; bottom: number };

/** The pairs of numbers in a path made of absolute moves, lines and curves. */
function pathBounds(d: string): Bounds[] {
	const numbers = [...d.matchAll(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gu)].map((found) => Number(found[0]));
	const xs = numbers.filter((_n, i) => i % 2 === 0);
	const ys = numbers.filter((_n, i) => i % 2 === 1);
	if (xs.length === 0 || ys.length === 0) return [];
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

/** A text's box, by its anchor and baseline. */
function textBounds(node: TextNode, measure: TextMeasurer): Bounds {
	const width = textWidth(node, measure);
	const left = { start: node.x, middle: node.x - width / 2, end: node.x - width }[
		node.anchor ?? "start"
	];
	const top = { alphabetic: node.y - node.size, middle: node.y - node.size / 2, hanging: node.y }[
		node.baseline ?? "alphabetic"
	];
	return { left, right: left + width, top, bottom: top + node.size };
}

/** The box of every mark of a node; a group's children, whatever it is cut to. */
function boundsOf(node: SceneNode, measure: TextMeasurer): Bounds[] {
	switch (node.kind) {
		case "group":
			return node.children.flatMap((child) => boundsOf(child, measure));
		case "rect":
			return [
				{ left: node.x, top: node.y, right: node.x + node.width, bottom: node.y + node.height },
			];
		case "circle":
			return [
				{
					left: node.cx - node.r,
					right: node.cx + node.r,
					top: node.cy - node.r,
					bottom: node.cy + node.r,
				},
			];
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

/** Every mark's box in a scene. */
export const allBounds = (scene: Scene, measure: TextMeasurer) =>
	scene.nodes.flatMap((node) => boundsOf(node, measure));

/** The width, height and radius of every mark that has one: none may be below zero. */
export function sizes(scene: Scene): number[] {
	const of = (node: SceneNode): number[] => {
		if (node.kind === "group") return node.children.flatMap((child) => of(child));
		if (node.kind === "rect") return [node.width, node.height];
		return node.kind === "circle" ? [node.r] : [];
	};
	return scene.nodes.flatMap((node) => of(node));
}

/** Every number a scene holds, anywhere in it. */
export function numbersIn(value: unknown): number[] {
	if (typeof value === "number") return [value];
	if (Array.isArray(value)) return value.flatMap((entry) => numbersIn(entry));
	if (typeof value === "object" && value !== null)
		return Object.values(value).flatMap((entry) => numbersIn(entry));
	return [];
}
