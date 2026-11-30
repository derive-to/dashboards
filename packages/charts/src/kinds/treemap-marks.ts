import type { Percent } from "../data/format";
import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { type UnseenThing, unseenLine } from "../marks/more";
import { tintOf } from "../marks/shade";
import type { Paint, SceneNode, TextNode } from "../scene/types";
import { LINE, MARK, OTHER, SPACE, TEXT } from "../theme";
import { type Label, type LabelRule, labelsOf, PAD, valueTop } from "./treemap-labels";
import type { Cell, TreemapLayout } from "./treemap-layout";

// A treemap's marks: each cell, filled in one hue as strong as its share is large, the largest
// the hue itself, by the heat grid's own ramp; the words inside it, white or dark, whichever
// reads better on the cell's shade; and the line under the plot that names the rows with no
// area. Other is filled in the quiet grey, by the same ramp.

/** What every cell of a treemap is drawn with. */
export type TreemapAt = LabelRule & {
	layout: TreemapLayout;
	/** The chart's own colour: every cell's but Other's. */
	own: Paint;
	/** The largest share of any cell drawn, which is drawn deepest. */
	most: number;
	measure: Measure;
	percent: Percent;
	/** The words it draws: the host's, else English. */
	words: AllWords;
	/** What a share is called in a tooltip and the table: of the total, or of the parts with a value. */
	share: string;
	env: Env;
};

/** A cell's colour: the chart's own, or Other's quiet grey. What its stop's swatch wears too. */
export const colorOf = (cell: Pick<Cell, "other">, at: Pick<TreemapAt, "own">): Paint =>
	cell.other ? OTHER : at.own;

/** A cell's tint: its colour, as strong as its share is large next to the largest. */
const tintIn = (cell: Cell, at: TreemapAt) =>
	tintOf(colorOf(cell, at), at.most > 0 ? cell.share / at.most : 0);

/**
 * A cell's words, each a text at its top left: the name's lines, and under them the value and its
 * share, each white or dark by the cell's tint.
 */
function labelNodes(cell: Cell, label: Label, at: TreemapAt): SceneNode[] {
	const x = cell.box.x + PAD;
	const on = tintIn(cell, at);
	const line = (down: number): Pick<TextNode, "kind" | "key" | "y" | "baseline" | "on"> => ({
		kind: "text",
		key: cell.key,
		y: cell.box.y + PAD + down,
		baseline: "hanging",
		on,
	});
	const under = line(valueTop(label.name.length));
	const { value, share } = label;
	const wide = value === undefined ? 0 : at.env.measure(value, TEXT.value);
	return [
		...label.name.map(
			(name, i): SceneNode => ({ ...line(i * LINE.pair), part: "name", x, ...name, ...TEXT.name }),
		),
		...(value === undefined
			? []
			: [{ ...under, part: "value" as const, x, text: value, ...TEXT.value }]),
		...(share === undefined
			? []
			: [
					{
						...under,
						part: "share" as const,
						x: x + wide + SPACE.value,
						text: share,
						...TEXT.name,
					},
				]),
	];
}

/** A cell: its fill, and its words when they have room. */
const cellOf = (cell: Cell, label: Label | undefined, at: TreemapAt): SceneNode[] => [
	{
		kind: "rect",
		part: "cell",
		key: cell.key,
		...cell.box,
		radius: MARK.round,
		fill: tintIn(cell, at),
	},
	...(label === undefined ? [] : labelNodes(cell, label, at)),
];

/** Every cell, largest first: its fill, and its words when they have room. */
export function cellNodes(at: TreemapAt): SceneNode[] {
	const { cells } = at.layout;
	const labels = labelsOf(cells, at);
	return cells.flatMap((cell, i) => cellOf(cell, labels[i], at));
}

/**
 * The line under the plot that names the rows not drawn, by why (`unseenLine`): with no value,
 * below zero, at zero, and too small to draw; the first two said to be left out of the shares
 * written in the cells; on two lines where the layout gave it room for them. Nothing when there
 * are none.
 */
export function footNodes(rows: readonly UnseenThing[], at: TreemapAt): SceneNode[] {
	const y = at.layout.foot;
	if (y === undefined) return [];
	const { lines } = at.layout;
	return unseenLine(rows, { y, width: at.env.width, env: at.env, shared: true, lines });
}
