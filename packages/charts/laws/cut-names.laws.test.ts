import { describe, expect, it } from "vitest";
import { renderSvg, type Scene, type TextNode } from "../src/index";
import { KINDS, sized } from "./every-kind";
import { flat } from "./scene";

// Law: a text a chart cuts to fit can still be read whole. In every kind, at every width from a
// phone's tile to a wide one, under a title far longer than the picture, each text that ends
// in an ellipsis carries its whole text (`full`), which begins as the cut one does, and the SVG
// writes that whole text as the text's `<title>`, where a pointer resting on it reads it.

const LONG = "Open support tickets by the region that first answered them, this quarter and last";
const WIDTHS = [90, 140, 200, 320, 480];

/** Every text of a scene that is cut and does not carry its whole. */
function unreadable(scene: Scene): string[] {
	const svg = renderSvg(scene);
	return flat(scene.nodes).flatMap((node) => {
		if (node.kind !== "text" || !node.text.includes("…")) return [];
		return carries(node, svg) ? [] : [node.text];
	});
}

/**
 * Whether a cut text carries its whole, begun as what it shows before the ellipsis (a name cut
 * before its value is followed by the value), written as its title.
 */
const carries = (node: TextNode, svg: string) =>
	node.full?.startsWith(node.text.split("…")[0]?.trimEnd() ?? "") === true &&
	svg.includes(`<title>${node.full}</title>`);

describe.each(Object.entries(KINDS))("a %s chart", (_name, kind) => {
	it.each(WIDTHS)("at %i wide, under a long title, cuts no text it cannot give whole", (width) => {
		const env = sized(width, 240);
		const scenes = [kind.draw(env), kind.headed({ title: LONG, subtitle: LONG }, env)];
		expect(scenes.flatMap((scene) => unreadable(scene))).toEqual([]);
	});
});
