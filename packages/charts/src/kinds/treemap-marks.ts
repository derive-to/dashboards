import type { Percent } from "../data/format";
import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { groupsLine } from "../marks/more";
import { strengthOf } from "../marks/shade";
import type { HoverColumn, Paint, SceneNode, TextNode } from "../scene/types";
import { LINE, MARK, OTHER, SPACE, TEXT } from "../theme";
import { type Label, type LabelRule, labelsOf, PAD, valueTop } from "./treemap-labels";
import type { Cell, TreemapLayout } from "./treemap-layout";

// A treemap's marks: each cell, filled in one hue as strong as its share is large, the largest
// deepest, by the heat grid's own ramp; the words inside it, in ink, which reads on every shade
// since the ramp stops short of the full hue; and the line under the plot that names the rows
// with no area. Other is filled in the quiet grey, by the same ramp.

/** What every cell of a treemap is drawn with. */
export type TreemapAt = LabelRule & {
	layout: TreemapLayout;
	/** The chart's own colour: every cell's but Other's. */
	own: Paint;
	/** How strong the hue is in the deepest cell, with its words on it: as deep as the ink still reads on this colour. */
	deepest: number;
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

/** How a cell is filled: its colour, as strong as its share is large next to the largest. */
const fillOf = (cell: Cell, at: TreemapAt) => ({
	fill: colorOf(cell, at),
	opacity: strengthOf(at.most > 0 ? cell.share / at.most : 0, at.deepest),
});

/** A cell's words, each a text at its top left: the name's lines, and under them the value and its share. */
function labelNodes(cell: Cell, label: Label, at: TreemapAt): SceneNode[] {
	const x = cell.box.x + PAD;
	const line = (down: number): Pick<TextNode, "kind" | "key" | "y" | "baseline"> => ({
		kind: "text",
		key: cell.key,
		y: cell.box.y + PAD + down,
		baseline: "hanging",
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
		...fillOf(cell, at),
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
 * The line under the plot that names the rows not drawn: first those with no value, which the
 * shares written in the cells leave out, then those with no area or too small; nothing when
 * there are none.
 */
export function footNodes(
	rows: { undrawn: readonly HoverColumn[]; none: readonly HoverColumn[] },
	at: TreemapAt,
): SceneNode[] {
	const y = at.layout.foot;
	if (y === undefined) return [];
	const { env, words } = at;
	return groupsLine(
		[
			{ left: rows.none, says: words.notInShares },
			{ left: rows.undrawn, says: words.notDrawn },
		],
		{ y, width: env.width, env },
	);
}
