import { percentText } from "../data/format";
import type { Env, Header, Measure } from "../data/types";
import { wordsOf } from "../data/words";
import { contentBox } from "../layout/frame";
import type { Box, HoverColumn, SceneNode, UnseenRow } from "../scene/types";
import type { PartRow } from "./parts-data";
import { leastShare, rowsAlone } from "./parts-layout";
import { tableNodes } from "./parts-marks";
import { rowsSaid } from "./parts-table";
import { wholeOf } from "./parts-whole";
import { columnsOf, labelOfShare, unseenRows } from "./parts-words";

// Parts none of which has a length (each missing, zero or below zero), named in rows with why,
// as a parts chart sorted by value names them when it has no bar. Any chart of a whole draws them
// so: a treemap of no part above zero says what such a parts chart of the same rows says.

/** The rows that name such parts, the box they are in, and the table a screen reader reads of them. */
export type Unnamed = {
	nodes: SceneNode[];
	plot: Box;
	columns: HoverColumn[];
	unseen: UnseenRow[];
};

/** Parts with no length, named in rows under a header: nothing when there is no room for a row. */
export function partsUnseen(
	rows: readonly PartRow[],
	at: { header: Header; measure: Measure; env: Env },
): Unnamed | undefined {
	const { env } = at;
	const says = { measure: at.measure, percent: percentText(env.locale), words: wordsOf(env) };
	// Named as a treemap lays its parts: by value, ties by key, whatever order they came in.
	const whole = wholeOf(rows, { ...says, least: leastShare(env), sort: "value" });
	const words = rowsSaid(says, whole.slices.length > 0);
	const layout = rowsAlone({ whole, box: contentBox(env, at.header), env, says, words }, at.header);
	if (!layout.roomy) return undefined;
	return {
		plot: layout.plot,
		nodes: tableNodes({ ...says, layout, whole, paints: new Map(), env }),
		columns: columnsOf(at.measure, labelOfShare(whole, says.words)),
		unseen: unseenRows(whole.unseen, says, whole.slices.length > 0),
	};
}
