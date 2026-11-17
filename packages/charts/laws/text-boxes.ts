import type { RectNode, Scene, SceneNode, TextMeasurer, TextNode } from "../src/index";
import type { Bounds } from "./scene";

// Where each text and each bar of a scene is, so a law can say that no two texts overlap and
// that no number is written over a bar.

/** Every node of a scene, groups opened. */
const flat = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((node) => (node.kind === "group" ? flat(node.children) : [node]));

/** A text's box, by its anchor and baseline, with its width as the layout measured it. */
function textBox(node: TextNode, measure: TextMeasurer): Bounds {
	const width = measure(node.text, {
		size: node.size,
		...(node.weight === undefined ? {} : { weight: node.weight }),
	});
	const left = { start: node.x, middle: node.x - width / 2, end: node.x - width }[
		node.anchor ?? "start"
	];
	const top = { alphabetic: node.y - node.size, middle: node.y - node.size / 2, hanging: node.y }[
		node.baseline ?? "alphabetic"
	];
	return { left, right: left + width, top, bottom: top + node.size };
}

/** The boxes of a scene's texts, each with its part. */
export const textBoxes = (scene: Scene, measure: TextMeasurer) =>
	flat(scene.nodes)
		.filter((n): n is TextNode => n.kind === "text")
		.map((n) => ({ part: n.part ?? "", text: n.text, box: textBox(n, measure) }));

/** The boxes of a scene's rects with a part. */
export const rectBoxes = (scene: Scene, part: string): Bounds[] =>
	flat(scene.nodes)
		.filter((n): n is RectNode => n.kind === "rect" && n.part === part)
		.map((n) => ({ left: n.x, top: n.y, right: n.x + n.width, bottom: n.y + n.height }));

/** Whether two boxes share more than a hair of area. */
export const overlap = (a: Bounds, b: Bounds, hair = 0.5) =>
	a.left < b.right - hair &&
	b.left < a.right - hair &&
	a.top < b.bottom - hair &&
	b.top < a.bottom - hair;

/** Every pair of texts whose boxes overlap, by their words. */
export function overlappingTexts(scene: Scene, measure: TextMeasurer): string[] {
	const boxes = textBoxes(scene, measure);
	return boxes.flatMap((a, i) =>
		boxes.slice(i + 1).flatMap((b) => (overlap(a.box, b.box) ? [`${a.text} / ${b.text}`] : [])),
	);
}
