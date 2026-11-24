import type { Env, Header } from "../data/types";
import { aroundHeight, contentBox, LEAST_PLOT } from "../layout/frame";
import type { Box } from "../scene/types";
import { MARK } from "../theme";
import type { Slice, Whole } from "./parts-data";
import { type Leader, leadersOf } from "./parts-leaders";
import {
	columnsFor,
	cut,
	type From,
	heightOf,
	LABEL_LINE,
	LEAD,
	linesOf,
	type Plan,
	plansOf,
	type Segment,
	THICK,
	UNDER,
	wantsIn,
} from "./parts-plans";
import { ROW_LINE, type Says, type Table, tableOf, totalOf } from "./parts-table";
import { LABEL_REACH, type Label, labelOf } from "./parts-text";

// Where a parts chart's marks go. The bar runs the plot's whole width, each segment as long as
// its share of the bar less the gaps. Over it, the labels: on one line, or two, or with the
// smallest parts' labels left out; under it, a small table naming whatever has no label (a
// part left unlabelled, a part with no segment), and the total. With no room over the bar for
// labels, the bar stands at the top with a row for every part under it. The first plan, best
// first (`parts-plans.ts`), that fits the box is the one drawn; when none fits whole, the first
// whose table can be cut short to fit.

export type { Segment } from "./parts-plans";

/** The gap of surface between two segments: the parting of a whole's fills. */
const PARTING = MARK.parting;
/** The narrowest segment a pointer can be expected to find: thinner ones fold into Other when two or more are. */
const FINDABLE = 4;

/** A label set over the bar: its words, the middle of its two lines, and the leader that ties it to its segment. */
export type Placed = {
	slice: Slice;
	label: Label;
	x: number;
	y: number;
	leader: Leader | undefined;
};

export type PartsLayout = {
	/** The bar's box: the plot. */
	plot: Box;
	segments: readonly Segment[];
	labels: readonly Placed[];
	table: Table | undefined;
	/** Where the total is written, under the bar's right end, when there is room for it. */
	total: { x: number; y: number } | undefined;
	/** The height the chart asks for at this width, every label and row drawn. */
	natural: number;
	/** Whether the box has room across for the bar and a way to name its parts, at any height. */
	across: boolean;
	/** Whether the box holds the bar and a way to name its parts. */
	roomy: boolean;
};

/** The least share of the whole a part needs for a pointer to find its segment in this width. */
export const leastShare = (env: Pick<Env, "width">) => FINDABLE / Math.max(1, env.width);

/** Each slice's segment along the bar from the box's left, in order, its width shared out less the gaps. */
function segmentsOf(slices: readonly Slice[], box: Box): Segment[] {
	const room = Math.max(0, box.width - PARTING * Math.max(0, slices.length - 1));
	let x = box.x;
	return slices.map((slice) => {
		const width = room * slice.share;
		const segment = { slice, x, width };
		x += width + PARTING;
		return segment;
	});
}

/** Where a parts chart's marks go, by the first plan that fits its box. */
export function layoutOf(whole: Whole, at: { header: Header; env: Env; says: Says }): PartsLayout {
	const box = contentBox(at.env, at.header);
	const segments = segmentsOf(whole.slices, box);
	const from: From = { whole, segments, box, env: at.env, says: at.says };
	const plans = plansOf(from);
	const height = (plan: Plan) => heightOf(plan, wantsIn(from, plan.form));
	const best = plans[0];
	const chosen =
		plans.find((p) => height(p) <= box.height) ??
		plans.find((p) => height(p) - cut(p) <= box.height);
	// A box sized to the chart has room for the total under the bar too, when it is the whole.
	const totalled = whole.complete && best?.rows.length === 0 ? UNDER + ROW_LINE : 0;
	const natural = best === undefined ? 0 : aroundHeight(at.header) + height(best) + totalled;
	const across = segments.length > 0 && box.width >= LEAST_PLOT && best !== undefined;
	const roomy = across && chosen !== undefined;
	return drawnBy(chosen ?? { form: "short", spots: [], rows: [] }, from, {
		natural,
		across,
		roomy,
	});
}

/** The layout a plan draws. */
function drawnBy(
	plan: Plan,
	from: From,
	at: { natural: number; across: boolean; roomy: boolean },
): PartsLayout {
	const { box, segments } = from;
	const wants = wantsIn(from, plan.form);
	const { lines, gap } = linesOf(plan, wants);
	const half = LABEL_REACH;
	const centre = (line: 0 | 1) => box.y + LABEL_LINE / 2 + (lines - 1 - line) * (LABEL_LINE + LEAD);
	const top = box.y + (lines === 0 ? 0 : lines * LABEL_LINE + (lines === 2 ? LEAD : 0) + gap);
	const band = (line: 0 | 1) => (line === 0 ? top : centre(0) - half - 2);
	const leaders = leadersOf(wants, plan.spots, { top, centre, half, band });
	const labels = segments.flatMap((s, i): Placed[] => {
		const spot = plan.spots[i];
		if (spot === undefined) return [];
		const label = labelOf(s.slice, plan.form, from.env);
		return [{ slice: s.slice, label, x: spot.centre, y: centre(spot.line), leader: leaders[i] }];
	});
	const under = { box, says: from.says, env: from.env, whole: from.whole };
	const columns = columnsFor(plan.rows, from);
	const table = tableOf(plan.rows, { ...under, columns, y: top + THICK + UNDER });
	return {
		plot: { x: box.x, y: top, width: Math.max(1, box.width), height: THICK },
		segments,
		labels,
		table,
		total: totalOf(table, { ...under, y: top + THICK + UNDER + ROW_LINE / 2 }),
		...at,
	};
}
