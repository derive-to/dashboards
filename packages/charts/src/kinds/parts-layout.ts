import type { Env, Header } from "../data/types";
import { aroundHeight, contentBox, LEAST_PLOT } from "../layout/frame";
import type { Box } from "../scene/types";
import { MARK } from "../theme";
import type { PartNames, Slice, Whole } from "./parts-data";
import {
	CLEAR,
	type Leader,
	leadersCrossText,
	leadersMeet,
	leadersOf,
	leadersTurnOverNames,
} from "./parts-leaders";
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
import {
	ROW_LINE,
	rowsSaid,
	type Says,
	type Table,
	type TableRow,
	tableOf,
	totalOf,
} from "./parts-table";
import { LABEL_REACH, type Label, labelOf } from "./parts-text";

// Where a parts chart's marks go. The bar runs the plot's whole width, each segment as long as
// its share of the bar less the gaps. Over it, the labels: on one line, or two, or with the
// smallest parts' labels left out; under it, a small table naming whatever has no label (a
// part left unlabelled, a part with no segment), and the total. With no room over the bar for
// labels, the bar stands at the top with a row for every part under it. The first plan, best
// first (`parts-plans.ts`), that fits the box is the one drawn; when none fits whole, the first
// whose table can be cut short to fit. With the names asked under, the bar stands at the top
// and the same lines of labels are set mirrored below it, the table and the total under them.

export type { Segment } from "./parts-plans";

/** The gap of surface between two segments: the parting of a whole's fills. */
const PARTING = MARK.parting;
/**
 * The narrowest segment a pointer can be expected to find: thinner ones fold into Other when two
 * or more are, and a lone one is found in a band this wide.
 */
const FINDABLE = 4;

/** A label set beside the bar: its words, the middle of its two lines, and the leader that ties it to its segment. */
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
	/** Where the total is written, under the bar's right end and any labels there, when there is room for it. */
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

/**
 * The box a pointer finds a segment in: the segment itself, or, for one thinner than a pointer
 * can find (a lone part that thin, which has no other to fold with), a band that wide centred on
 * it, cut at the bar's ends. Half of it is never more than half a segment and the gap beside it,
 * so it never reaches a neighbour's own segment: a pointer on a segment finds that segment.
 */
export function bandOf(segment: Segment, plot: Box): Box {
	const half = Math.max(segment.width, FINDABLE) / 2;
	const middle = segment.x + segment.width / 2;
	const from = Math.max(plot.x, middle - half);
	const to = Math.min(plot.x + plot.width, middle + half);
	return { x: from, y: plot.y, width: Math.max(0, to - from), height: plot.height };
}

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

/**
 * With no part above zero there is no bar: every part given is named in a row from the top of
 * the box, each saying why it has no segment, as many as fit and the rest on one line. Any
 * chart of a whole with no part above zero names its parts so (`parts-alone.ts`).
 */
export function rowsAlone(from: Omit<From, "segments" | "names">, header: Header): PartsLayout {
	const { box } = from;
	const rows = from.whole.unseen.map((u): TableRow => ({ unseen: u }));
	const columns = columnsFor(rows, from);
	const under = { box, says: from.says, env: from.env, whole: from.whole, words: from.words };
	const table = tableOf(rows, { ...under, columns, y: box.y });
	const across = columns !== undefined && box.width >= LEAST_PLOT;
	return {
		plot: { x: box.x, y: box.y, width: Math.max(1, box.width), height: ROW_LINE },
		segments: [],
		labels: [],
		table,
		total: undefined,
		natural: across ? aroundHeight(header) + rows.length * ROW_LINE : 0,
		across,
		roomy: across && box.height >= ROW_LINE,
	};
}

/**
 * Where a parts chart's marks go: by the first plan that fits its box, its names over the bar
 * or under it as asked, or rows alone with no bar.
 */
export function layoutOf(
	whole: Whole,
	at: { header: Header; env: Env; says: Says; names: PartNames },
): PartsLayout {
	const box = contentBox(at.env, at.header);
	const segments = segmentsOf(whole.slices, box);
	const words = rowsSaid(at.says, whole.slices.length > 0);
	const { env, says, names } = at;
	const from: From = { whole, segments, box, env, says, words, names };
	return segments.length === 0 && whole.unseen.length > 0
		? rowsAlone(from, at.header)
		: barOf(from, at.header);
}

/** Where a bar and its labels go, by the first plan that fits the box. */
function barOf(from: From, header: Header): PartsLayout {
	const { whole, segments, box } = from;
	// A plan whose leaders would touch, run through another label's text, or turn across over a
	// name next to the bar, is never drawn: the chart falls back to the next, as when labels do
	// not fit.
	const plans = plansOf(from).filter((plan) => {
		const { leaders, texts } = placesOf(plan, from);
		const lines = plan.spots.map((spot) => spot?.line);
		return (
			!leadersMeet(leaders) &&
			!leadersCrossText(leaders, texts) &&
			!leadersTurnOverNames(leaders, lines, texts)
		);
	});
	const height = (plan: Plan) => heightOf(plan, wantsIn(from, plan.form));
	const best = plans[0];
	const chosen =
		plans.find((p) => height(p) <= box.height) ??
		plans.find((p) => height(p) - cut(p) <= box.height);
	// A box sized to the chart has room for the total under the bar too, when it is the whole.
	const totalled = whole.complete && best?.rows.length === 0 ? UNDER + ROW_LINE : 0;
	const natural = best === undefined ? 0 : aroundHeight(header) + height(best) + totalled;
	const across = segments.length > 0 && box.width >= LEAST_PLOT && best !== undefined;
	const roomy = across && chosen !== undefined;
	return drawnBy(chosen ?? { form: "short", spots: [], rows: [] }, from, {
		natural,
		across,
		roomy,
	});
}

/**
 * Where a plan sets its bar and its lines of labels, where what goes under them starts, and the
 * leaders it draws. The labels are set out from the bar's edge they are next to: its top, with
 * the bar under the room they take; or, with the names under, its lower edge, with the bar at
 * the top of the box. Either way the first line is the one next to the bar, the second past it,
 * and a leader runs the same way mirrored.
 */
function placesOf(plan: Plan, from: From) {
	const wants = wantsIn(from, plan.form);
	const { gap, room } = linesOf(plan, wants);
	// How far down the box the bar stands, how far down the bar its edge next to the labels is,
	// which way the labels lie from that edge, and how much room they take under the bar.
	const side =
		from.names === "under"
			? { bar: 0, edge: THICK, away: 1, labels: room }
			: { bar: room, edge: 0, away: -1, labels: 0 };
	const top = from.box.y + side.bar;
	const edge = top + side.edge;
	const centre = (line: 0 | 1) =>
		edge + side.away * (gap + LABEL_LINE / 2 + line * (LABEL_LINE + LEAD));
	// A leader leaves a label clear of its text, and turns clear of the text of the line it passes.
	const reach = side.away * (LABEL_REACH + CLEAR);
	const foot = (line: 0 | 1) => centre(line) - reach;
	const band = (line: 0 | 1) => (line === 0 ? edge : centre(0) + reach);
	const texts = plan.spots.map((spot, i) => {
		const want = wants[i];
		if (want === undefined || spot === undefined) return null;
		const y = centre(spot.line);
		return {
			left: spot.centre - want.width / 2,
			right: spot.centre + want.width / 2,
			top: y - LABEL_LINE / 2,
			bottom: y + LABEL_LINE / 2,
		};
	});
	return {
		top,
		centre,
		below: top + THICK + side.labels,
		leaders: leadersOf(wants, plan.spots, { edge, foot, band }),
		texts,
	};
}

/** The layout a plan draws. */
function drawnBy(
	plan: Plan,
	from: From,
	at: { natural: number; across: boolean; roomy: boolean },
): PartsLayout {
	const { box, segments } = from;
	const { top, centre, below, leaders } = placesOf(plan, from);
	const labels = segments.flatMap((s, i): Placed[] => {
		const spot = plan.spots[i];
		if (spot === undefined) return [];
		const label = labelOf(s.slice, plan.form, from.env);
		return [{ slice: s.slice, label, x: spot.centre, y: centre(spot.line), leader: leaders[i] }];
	});
	const under = { box, says: from.says, env: from.env, whole: from.whole, words: from.words };
	const columns = columnsFor(plan.rows, from);
	const table = tableOf(plan.rows, { ...under, columns, y: below + UNDER });
	return {
		plot: { x: box.x, y: top, width: Math.max(1, box.width), height: THICK },
		segments,
		labels,
		table,
		total: totalOf(table, { ...under, y: below + UNDER + ROW_LINE / 2 }),
		...at,
	};
}
