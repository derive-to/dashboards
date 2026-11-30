import type { SceneNode, TextNode } from "../scene/types";
import type { TextMeasurer } from "../text/measure";

// How far a mark reaches, read from the mark itself: a row asks its own marks where they end,
// so what is laid out beside it (a tooltip) starts past them.

/** A text's width as it was measured: each of its runs at its own weight. */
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

/** How far right a mark reaches; nothing for one with no single place (a path, a group). */
export function rightOf(node: SceneNode, measure: TextMeasurer): number | undefined {
	if (node.kind === "rect" || node.kind === "image") return node.x + node.width;
	if (node.kind === "line") return Math.max(node.x1, node.x2);
	if (node.kind === "circle") return node.cx + node.r;
	if (node.kind !== "text") return undefined;
	const width = textWidth(node, measure);
	const shift = { start: width, middle: width / 2, end: 0 }[node.anchor ?? "start"];
	return node.x + shift;
}
