import type { Env } from "../data/types";
import type { Box } from "../scene/types";
import { SPACE } from "../theme";
import type { PartNames, Slice, Whole } from "./parts-data";
import { OVERLAP, type Spot, spotsOf, type Want } from "./parts-labels";
import { over } from "./parts-leaders";
import { columnsOf, ROW_LINE, type RowsSaid, type Says, type TableRow } from "./parts-table";
import { type Form, LABEL_HEIGHT, labelOf } from "./parts-text";

// The ways a parts chart may be laid out, best first, and how tall each is. Every label whole
// on one line, then on two; then short (a name and a share) on one line, then two; then a table
// naming every part under the bar alone; only then labels with the smallest parts' left out,
// named in rows under the bar. A part with no segment is always a row under the bar. The plans
// are the same with the names over the bar and under it: only which of a label's two lines is
// next to the bar differs, and so where its leader may leave it.

/** The bar's thickness: the house bar's and a little more, as the chart's one mark. */
export const THICK = 24;
/** The height a line of labels takes, and the band between a line and the bar where leaders turn. */
export const LABEL_LINE = LABEL_HEIGHT;
export const LEAD = 12;
/** Room between a label with no leader and the bar: what a number keeps from its bar. */
const NEAR = SPACE.value;
/** Room between the bar and the table under it. */
export const UNDER = SPACE.under + 3;

/** A segment of the bar: its slice, and where it runs. */
export type Segment = { slice: Slice; x: number; width: number };

/**
 * What a layout is worked out from: the whole, its segments, the box, where the names go, and
 * each row's words, written once a draw (`rowsSaid`).
 */
export type From = {
	whole: Whole;
	segments: readonly Segment[];
	box: Box;
	env: Env;
	says: Says;
	words: RowsSaid;
	names: PartNames;
};

/** One way to lay the chart out: its labels' form and spots (none in a table alone), and the rows under the bar. */
export type Plan = { form: Form; spots: readonly (Spot | undefined)[]; rows: readonly TableRow[] };

/**
 * The labels wanted beside the segments in a form. A label's foot is its line next to the bar:
 * its numbers' over the bar, its name's under it. A name is taken to be at least as wide as a
 * straight tick needs to stand over (`OVERLAP`), so a part with a very short name can still be
 * tied by one.
 */
export const wantsIn = (from: From, form: Form): Want[] =>
	from.segments.map((s) => {
		const { width, lines } = labelOf(s.slice, form, from.env);
		const foot = from.names === "under" ? Math.max(lines.name, OVERLAP) : lines.numbers;
		return { left: s.x, right: s.x + s.width, width, foot, size: s.slice.value };
	});

/**
 * How many lines of labels a plan sets; the gap between the line next to the bar and the bar: a
 * leader's band when a label there is tied to its segment, or two lines are set (the leaders
 * from the further one run through it), else a number's gap from its bar; and the room the
 * labels take in all, that gap with them.
 */
export function linesOf(plan: Plan, wants: readonly Want[]) {
	const used = plan.spots.flatMap((s) => (s === undefined ? [] : [s.line]));
	const lines = used.length === 0 ? 0 : Math.max(...used) + 1;
	const tied = plan.spots.some((s, i) => {
		const want = wants[i];
		return s?.line === 0 && want !== undefined && !over(want, s.centre);
	});
	const gap = lines === 0 ? 0 : tied || lines === 2 ? LEAD : NEAR;
	return { lines, gap, room: lines * LABEL_LINE + (lines === 2 ? LEAD : 0) + gap };
}

/** How tall a plan is: its lines of labels and the gap between them and the bar, the bar, and its table. */
export function heightOf(plan: Plan, wants: readonly Want[]) {
	const table = plan.rows.length === 0 ? 0 : UNDER + plan.rows.length * ROW_LINE;
	return linesOf(plan, wants).room + THICK + table;
}

/**
 * How much shorter a plan's table may be cut: its rows of parts with no segment, to one line
 * that names them. A segment's row is never cut, so no colour on the bar goes unnamed.
 */
export const cut = (plan: Plan) =>
	Math.max(0, plan.rows.filter((row) => "unseen" in row).length - 1) * ROW_LINE;

/** The ways labels are tried, best first: whole, then short; one line, then two; then left out. */
const TRIES = [
	{ form: "full", lines: 1, drop: false },
	{ form: "full", lines: 2, drop: false },
	{ form: "short", lines: 1, drop: false },
	{ form: "short", lines: 2, drop: false },
	{ form: "full", lines: 2, drop: true },
	{ form: "full", lines: 1, drop: true },
] as const;

/** A plan of labels tried one way; nothing when they do not fit, or more are left out than kept. */
function labelled(from: From, tried: (typeof TRIES)[number], unseen: readonly TableRow[]) {
	const span = { min: from.box.x, max: from.box.x + from.box.width };
	const spots = spotsOf(wantsIn(from, tried.form), { span, ...tried });
	if (spots === undefined) return [];
	const dropped = from.segments.filter((_s, i) => spots[i] === undefined);
	// A label left out is named in the table; more left out than labelled is a table's job.
	if (dropped.length > from.segments.length - dropped.length) return [];
	const rows = [...dropped.map((s): TableRow => ({ slice: s.slice })), ...unseen];
	return [{ form: tried.form, spots, rows }];
}

/** Whether a plan's rows, if any, have room across for the table's names. */
export const columnsFor = (rows: readonly TableRow[], from: Pick<From, "words" | "box" | "env">) =>
	columnsOf(
		rows.map((r) => from.words(r)),
		{ x: from.box.x, width: from.box.width, env: from.env },
	);

/** The plans to try, best first, each with room across for its table. */
export function plansOf(from: From): Plan[] {
	const unseen = from.whole.unseen.map((u): TableRow => ({ unseen: u }));
	const whole = TRIES.filter((t) => !t.drop).flatMap((t) => labelled(from, t, unseen));
	const dropping = TRIES.filter((t) => t.drop).flatMap((t) => labelled(from, t, unseen));
	const table: Plan = {
		form: "short",
		spots: [],
		rows: [...from.segments.map((s): TableRow => ({ slice: s.slice })), ...unseen],
	};
	return [...whole, table, ...dropping].filter(
		(p) => p.rows.length === 0 || columnsFor(p.rows, from) !== undefined,
	);
}
