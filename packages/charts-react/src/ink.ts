import type { Font, Scene, SceneNode, TextMeasurer } from "@derive-to/dashboards-charts";
import type { Ink } from "./hover";

// Where each row of ranked bars ends: its bar, its tick and its number. A tooltip beside a row
// keeps right of this, so the row it explains, and the rows it lies over, stay readable. Read
// from the scene's own marks, with the measure the scene was laid out with.

/** Every mark of a scene, groups opened. */
const marksOf = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((node) => (node.kind === "group" ? marksOf(node.children) : [node]));

/** A mark's middle up and down and its right end; undefined for a mark with no one place. */
function extentOf(
	node: SceneNode,
	measure: TextMeasurer,
): { mid: number; end: number } | undefined {
	if (node.kind === "rect") return { mid: node.y + node.height / 2, end: node.x + node.width };
	if (node.kind === "line")
		return { mid: (node.y1 + node.y2) / 2, end: Math.max(node.x1, node.x2) };
	if (node.kind !== "text") return undefined;
	const font: Font = {
		size: node.size,
		...(node.weight === undefined ? {} : { weight: node.weight }),
	};
	const width = measure(node.text, font);
	const end =
		node.anchor === "end" ? node.x : node.anchor === "middle" ? node.x + width / 2 : node.x + width;
	return { mid: node.y, end };
}

/** Each banded stop's row and where its ink ends; none for a scene whose stops are not rows. */
export function inkOf(scene: Scene, measure: TextMeasurer): Ink[] | undefined {
	const { hover } = scene;
	if (hover?.snap !== "y") return undefined;
	const extents = marksOf(scene.nodes).flatMap((node) => extentOf(node, measure) ?? []);
	return hover.stops.flatMap(({ band }) => {
		if (band === undefined) return [];
		const top = band.y;
		const bottom = band.y + band.height;
		const inside = extents.filter((e) => e.mid >= top && e.mid < bottom);
		return [{ top, bottom, end: Math.max(0, ...inside.map((e) => e.end)) }];
	});
}
