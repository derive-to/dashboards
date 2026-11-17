import type { Env, Header, Measure } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import { type Place, placeOn, valueAxis } from "../scale/value";
import type { HoverStop, Paint, Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { BAD, GOOD, INK, MUTED, TYPE } from "../theme";
import { type Span, signedOf, spansOf, summaryOf, type WaterfallStep } from "./waterfall-walk";

// A waterfall: how a total became another, one row per step, lying down so every name reads. A
// total is a quiet bar from zero; a change floats from the running total before it to the one
// after it, green when it moves the measure the good way and red the other. A hairline joins
// each bar's end to the next bar's start, so the eye can follow the running total down the rows.

export type { WaterfallStep } from "./waterfall-walk";

export type WaterfallOptions = Header & { measure: Measure };

const NAME = { size: TYPE.label };
const VALUE = { size: TYPE.value, weight: 500 };
/** A row is this tall at most and at least; a bar this thick at most. */
const ROW = { most: 36, least: 20 };
const THICK = 20;
const SOURCE_ROOM = 22;
/** How strong a total's quiet bar is. */
const QUIET = 0.85;

type Layout = {
	names: number;
	from: number;
	to: number;
	x: Place;
	rowHeight: number;
	thick: number;
	top: number;
	fit: number;
};

function layoutOf(texts: readonly string[], spans: readonly Span[], at: Context): Layout {
	const { env, options } = at;
	const widest = (all: readonly string[], font: { size: number; weight?: number }) =>
		Math.max(0, ...all.map((t) => env.measure(t, font)));
	const names = Math.min(env.width * 0.34, Math.ceil(widest(at.labels, NAME)));
	const room = Math.ceil(widest(texts, VALUE));
	// No ticks are drawn, so the axis is asked for fine steps: its round ends waste little room.
	const axis = valueAxis(
		spans.flatMap((s) => [s.from, s.to]),
		{ zero: "always", count: 12 },
	);
	// Bars that reach left of zero keep room for a number on their left, as on the right.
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
		fit: Math.max(1, Math.floor(height / rowHeight)),
		x: placeOn(axis, from, to),
	};
}

type Context = { options: WaterfallOptions; env: Env; labels: readonly string[] };
type RowPlace = Context & { layout: Layout; mid: number; text: string };

/** Which way a bar runs from its start to its data end: 1 to the right, -1 to the left, 0 not at all. */
const wayOf = (span: Span) => Math.sign(span.to - span.from);

/** A bar's colour: quiet for a total, good or bad for a change by the measure's `better`. */
function paintOf(span: Span, measure: Measure): Paint {
	if (span.total) return MUTED;
	const way = wayOf(span);
	if (way === 0) return MUTED;
	return way > 0 === (measure.better !== "down") ? GOOD : BAD;
}

/** One row: its name, its bar and its value. */
function rowNodes(label: string, span: Span, at: RowPlace): SceneNode[] {
	const { layout, mid } = at;
	const ends = [layout.x(span.from), layout.x(span.to)];
	const left = Math.min(...ends);
	const right = Math.max(...ends);
	const toRight = wayOf(span) >= 0;
	return [
		{
			kind: "text",
			part: "name",
			x: 0,
			y: mid,
			text: fitText(label, layout.names, NAME, at.env.measure),
			size: TYPE.label,
			fill: INK,
			baseline: "middle",
		},
		{
			kind: "rect",
			part: span.total ? "total" : "change",
			key: label,
			x: left,
			y: mid - layout.thick / 2,
			width: Math.max(1, right - left),
			height: layout.thick,
			fill: paintOf(span, at.options.measure),
			radius: toRight ? [0, 3, 3, 0] : [3, 0, 0, 3],
			...(span.total ? { opacity: QUIET } : {}),
		},
		...valueNodes({ left, right, toRight }, at),
	];
}

/** The value past the bar's far end, or past its near end when the far side has no room. */
function valueNodes(bar: { left: number; right: number; toRight: boolean }, at: RowPlace) {
	const wide = at.env.measure(at.text, VALUE);
	const right = { x: bar.right + 6, anchor: "start" as const };
	const left = { x: bar.left - 6, anchor: "end" as const };
	const fits = (side: typeof right | typeof left) =>
		side.anchor === "start" ? side.x + wide <= at.env.width : side.x - wide >= at.layout.names + 8;
	const side = (bar.toRight ? [right, left] : [left, right]).find((s) => fits(s));
	if (side === undefined) return [];
	const node: SceneNode = {
		kind: "text",
		part: "value",
		...side,
		y: at.mid,
		text: at.text,
		size: TYPE.value,
		weight: 500,
		fill: INK,
		baseline: "middle",
	};
	return [node];
}

/** The hairline from a bar's end down to the next bar, at the running total between them. */
function joinNodes(spans: readonly Span[], layout: Layout): SceneNode[] {
	return spans.slice(0, -1).map((span, i) => {
		const x = layout.x(span.to);
		const mid = layout.top + (i + 0.5) * layout.rowHeight;
		return {
			kind: "line",
			part: "join",
			x1: x,
			x2: x,
			y1: mid + layout.thick / 2,
			y2: mid + layout.rowHeight - layout.thick / 2,
			stroke: MUTED,
			strokeWidth: 1,
		};
	});
}

/** The zero line, the one heavier line, across every row. */
function zeroNodes(rows: number, layout: Layout): SceneNode[] {
	const x = layout.x(0);
	return [
		{
			kind: "line",
			part: "zero",
			x1: x,
			x2: x,
			y1: layout.top,
			y2: layout.top + rows * layout.rowHeight,
			stroke: INK,
			opacity: 0.4,
		},
	];
}

/** What a pointer finds on a row: the step's value, and the running total after it. */
function stopOf(label: string, span: Span, at: RowPlace): HoverStop {
	const { layout, mid, options } = at;
	return {
		x: layout.from,
		y: mid,
		title: label,
		band: { x: 0, y: mid - layout.rowHeight / 2, width: at.env.width, height: layout.rowHeight },
		items: [
			{
				key: label,
				label: options.measure.label,
				value: at.text,
				color: paintOf(span, options.measure),
				x: layout.x(span.to),
				y: mid,
				aside: `running total ${options.measure.text(span.to)}`,
			},
		],
	};
}

/** A waterfall of totals and the changes between them. */
export function waterfallChart(
	steps: readonly WaterfallStep[],
	options: WaterfallOptions,
	env: Env,
): Scene {
	const spans = spansOf(steps);
	const texts = spans.map((s) =>
		s.total ? options.measure.text(s.to) : signedOf(s.to - s.from, options.measure),
	);
	const context: Context = { options, env, labels: steps.map((s) => s.label) };
	const layout = layoutOf(texts, spans, context);
	const rows = spans.slice(0, layout.fit).map((span, i) => ({
		span,
		label: steps[i]?.label ?? "",
		at: {
			...context,
			layout,
			mid: layout.top + (i + 0.5) * layout.rowHeight,
			text: texts[i] ?? "",
		},
	}));
	return {
		width: env.width,
		height: env.height,
		plot: {
			x: layout.from,
			y: layout.top,
			width: layout.to - layout.from,
			height: rows.length * layout.rowHeight,
		},
		summary: summaryOf(steps, spans, options.measure),
		nodes: [
			...headerNodes(env, options),
			...joinNodes(spans.slice(0, rows.length), layout),
			...rows.flatMap(({ label, span, at }) => rowNodes(label, span, at)),
			...zeroNodes(rows.length, layout),
		],
		hover: { snap: "y", stops: rows.map(({ label, span, at }) => stopOf(label, span, at)) },
	};
}
