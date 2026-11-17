import { max } from "d3-array";
import { ENGLISH, type Env, type Header, type Measure } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import { placeOn, valueAxis } from "../scale/value";
import type { Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, MUTED, TYPE } from "../theme";
import { type RowPlace, rowNodes, stopOf, type WaterfallLayout } from "./waterfall-rows";
import {
	cleanSteps,
	type Span,
	signedOf,
	spansOf,
	summaryOf,
	type WaterfallStep,
} from "./waterfall-walk";

// A waterfall: how a total became another, one row per step, lying down so every name reads. A
// total is a quiet bar from zero; a change floats from the running total before it to the one
// after it, green when it moves the measure the good way and red the other. A hairline joins
// each bar's end to the next bar's start, so the eye can follow the running total down the rows.
// When the rows do not all fit, the changes just before a closing total are left out, a line
// says how many, and the closing total is kept under it, with no hairline across the gap.

export type { WaterfallStep } from "./waterfall-walk";

export type WaterfallOptions = Header & { measure: Measure };

const NAME = { size: TYPE.label };
const VALUE = { size: TYPE.value, weight: 500 };
const MORE = { size: TYPE.tick };
/** A row is this tall at most and at least; a bar this thick at most. */
const ROW = { most: 36, least: 20 };
const THICK = 20;
const SOURCE_ROOM = 22;
/** The bars keep at least this much width, whatever room the numbers ask for. */
const PLOT = 40;

type Context = { options: WaterfallOptions; env: Env; labels: readonly string[] };

/** The widest of some texts in a font; no spread, so any number of rows is safe. */
const widest = (texts: readonly string[], font: { size: number; weight?: number }, env: Env) =>
	max(texts, (t) => env.measure(t, font)) ?? 0;

function layoutOf(texts: readonly string[], spans: readonly Span[], at: Context): WaterfallLayout {
	const { env, options } = at;
	const names = Math.min(env.width * 0.34, Math.ceil(widest(at.labels, NAME, env)));
	// No ticks are drawn, so the axis is asked for fine steps: its round ends waste little room.
	const axis = valueAxis(
		spans.flatMap((s) => (s.known ? [s.from, s.to] : [])),
		{ zero: "always", count: 12 },
	);
	// Bars that reach left of zero keep room for a number on their left, as on the right. The
	// numbers never squeeze the bars under `PLOT`: a number with no room is left out instead.
	const sides = axis.min < 0 ? 2 : 1;
	const most = (env.width - names - 12 - 8 * sides - PLOT) / sides;
	const room = Math.max(0, Math.min(Math.ceil(widest(texts, VALUE, env)), most));
	const from = names + 12 + (axis.min < 0 ? room + 8 : 0);
	const to = Math.max(from + 1, env.width - room - 8);
	const top = headerHeight(options);
	const height = env.height - top - (options.source === undefined ? 0 : SOURCE_ROOM);
	const rowHeight = Math.max(ROW.least, Math.min(ROW.most, height / Math.max(1, spans.length)));
	return {
		names,
		from,
		to,
		top,
		rowHeight,
		thick: Math.min(THICK, rowHeight - 8),
		fit: Math.max(0, Math.floor(height / rowHeight)),
		x: placeOn(axis, from, to),
	};
}

/** A row drawn: its place in the data and the slot it is drawn in, top to bottom. */
type Slot = { index: number; slot: number };

/**
 * The rows drawn and the slot of the line that counts the rest: every row when all fit, else
 * the first that fit less one, and a closing total kept under the line in place of a change.
 */
function slotsOf(spans: readonly Span[], fit: number): { rows: Slot[]; more: number } {
	const count = spans.length;
	if (count <= fit) return { rows: spans.map((_s, i) => ({ index: i, slot: i })), more: -1 };
	const drawn = Math.max(0, fit - 1);
	const closes = drawn > 0 && spans.at(-1)?.total === true;
	const head = closes ? drawn - 1 : drawn;
	const rows = Array.from({ length: head }, (_v, i) => ({ index: i, slot: i }));
	return { rows: closes ? [...rows, { index: count - 1, slot: head + 1 }] : rows, more: head };
}

/** The middle of a slot. */
const middle = (layout: WaterfallLayout, slot: number) =>
	layout.top + (slot + 0.5) * layout.rowHeight;

/** The hairline from a bar's end down to the next row, at the running total between them. */
function joinNodes(
	rows: readonly Slot[],
	spans: readonly Span[],
	layout: WaterfallLayout,
): SceneNode[] {
	return rows.flatMap((row, i): SceneNode[] => {
		const next = rows[i + 1];
		const span = spans[row.index];
		// No hairline across the line that counts the rows left out.
		if (next === undefined || span === undefined || next.slot !== row.slot + 1) return [];
		const x = layout.x(span.to);
		const mid = middle(layout, row.slot);
		return [
			{
				kind: "line",
				part: "join",
				x1: x,
				x2: x,
				y1: mid + layout.thick / 2,
				y2: mid + layout.rowHeight - layout.thick / 2,
				stroke: MUTED,
				strokeWidth: 1,
			},
		];
	});
}

/** The zero line, the one heavier line, down each run of rows drawn next to each other. */
function zeroNodes(rows: readonly Slot[], layout: WaterfallLayout): SceneNode[] {
	const x = layout.x(0);
	const runs: { from: number; to: number }[] = [];
	for (const { slot } of rows) {
		const last = runs.at(-1);
		if (last?.to === slot) last.to = slot + 1;
		else runs.push({ from: slot, to: slot + 1 });
	}
	return runs.map((run) => ({
		kind: "line",
		part: "zero",
		x1: x,
		x2: x,
		y1: layout.top + run.from * layout.rowHeight,
		y2: layout.top + run.to * layout.rowHeight,
		stroke: INK,
		opacity: 0.4,
	}));
}

/** The line in its slot that says how many rows there was no room for. */
function moreLine(
	left: number,
	at: { layout: WaterfallLayout; slot: number; env: Env },
): SceneNode[] {
	// With no room for a single row there is no room for the line either.
	if (left <= 0 || at.layout.fit < 1) return [];
	const words = at.env.words ?? ENGLISH;
	return [
		{
			kind: "text",
			part: "more",
			x: 0,
			y: middle(at.layout, at.slot),
			text: fitText(words.more(left), at.env.width, MORE, at.env.measure),
			size: TYPE.tick,
			fill: MUTED,
			baseline: "middle",
		},
	];
}

/** A waterfall of totals and the changes between them. */
export function waterfallChart(
	given: readonly WaterfallStep[],
	options: WaterfallOptions,
	env: Env,
): Scene {
	const steps = cleanSteps(given);
	const spans = spansOf(steps);
	const texts = spans.map((s) => {
		if (!s.known) return "";
		return s.total ? options.measure.text(s.to) : signedOf(s.change, options.measure);
	});
	const context: Context = { options, env, labels: steps.map((s) => s.label) };
	const layout = layoutOf(texts, spans, context);
	const { rows, more } = slotsOf(spans, layout.fit);
	const words = env.words ?? ENGLISH;
	const placed = rows.flatMap(({ index, slot }) => {
		const span = spans[index];
		if (span === undefined) return [];
		const at: RowPlace = {
			measure: options.measure,
			env,
			words,
			layout,
			index,
			mid: middle(layout, slot),
			text: texts[index] ?? "",
		};
		return [{ span, label: steps[index]?.label ?? "", at }];
	});
	const slots = rows.length + (more >= 0 ? 1 : 0);
	return {
		width: env.width,
		height: env.height,
		plot: {
			x: layout.from,
			y: layout.top,
			width: layout.to - layout.from,
			height: Math.max(1, slots * layout.rowHeight),
		},
		summary: summaryOf(steps, spans, { measure: options.measure, shown: rows.length }),
		nodes: [
			...headerNodes(env, options),
			...joinNodes(rows, spans, layout),
			...placed.flatMap(({ label, span, at }) => rowNodes(label, span, at)),
			...zeroNodes(rows, layout),
			...moreLine(spans.length - rows.length, { layout, slot: more, env }),
		],
		hover: { snap: "y", stops: placed.map(({ label, span, at }) => stopOf(label, span, at)) },
	};
}
