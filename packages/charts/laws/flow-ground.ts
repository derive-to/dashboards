import { INK, MUTED, type Paint, type Scene, type TextMeasurer } from "../src/index";
import { flat, overlap, pathBounds, textBounds } from "./scene";

// What a word over a flow's ribbons is read on. A ribbon is a light tint of its colour, and
// where ribbons cross their tints add up, so no ink reads on every ground they make: two
// ribbons of the palette's sixth colour leave the ink at 3.74:1 in the dark theme, three at
// 2.52:1. So a word whose box meets a ribbon's is set on a ring of the surface, and is read on
// the surface whatever lies under it, in a paint that reads there. A ribbon's box here is every
// point its outline names, its curves' control points too, so it holds the ribbon.

/** The paints a flow's words wear: each reads at 4.5:1 on the surface of both themes (`theme-palette.laws.test.ts`). */
export const WORD_PAINTS: readonly Paint[] = [INK, MUTED];

/** Every paint a text is drawn in: its own, and each of its runs'. */
const paintsOf = (node: { fill: Paint; runs?: readonly { fill?: Paint }[] }) => [
	node.fill,
	...(node.runs ?? []).flatMap((run) => (run.fill === undefined ? [] : [run.fill])),
];

/** Each word over a ribbon that is not on the surface's ring, or wears a paint not among `WORD_PAINTS`, by its text. */
export function unringed(scene: Scene, measure: TextMeasurer): string[] {
	const nodes = flat(scene.nodes);
	const ribbons = nodes.flatMap((node) =>
		node.kind === "path" && node.part === "link" ? pathBounds(node.d) : [],
	);
	return nodes.flatMap((node) => {
		if (node.kind !== "text") return [];
		const box = textBounds(node, measure);
		if (!ribbons.some((ribbon) => overlap(box, ribbon))) return [];
		const read = node.halo === true && paintsOf(node).every((paint) => WORD_PAINTS.includes(paint));
		return read ? [] : [node.text];
	});
}
