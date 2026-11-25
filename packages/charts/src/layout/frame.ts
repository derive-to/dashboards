import { said } from "../data/format";
import type { Env, Header } from "../data/types";
import type { AllWords } from "../data/words";
import type { Box, Scene, SceneNode } from "../scene/types";
import { fitsWhole, fitted } from "../text/measure";
import { LINE, SPACE, TEXT } from "../theme";

// The room around a plot: the chart's own title, subtitle and source, and the margins its axis
// labels were measured to need. A chart with a header carries it inside the picture, so a saved
// or shared picture says what it shows.

/** The room a header's two lines take. */
const TITLE_LINE = LINE.title;
const SUBTITLE_LINE = LINE.subtitle;
/** The room between the header and what is under it: the header's own, wider than any gap inside a plot so the two read apart. */
const HEADER_GAP = 12;
/** The room a source takes at the foot: a line of its text, and the gap over it. */
const SOURCE_ROOM = LINE.source + SPACE.gutter;
/** How far a header's text is kept off the picture's edge and off the line over it. */
const EDGE = 2;
/** Where a plot starts when nothing is over it: far enough down that its top number is drawn whole. */
const TOP_INSET = 8;

/** A header's lines as they are drawn: a host's text that is empty is no line, as any text it gives. */
const linesOf = (header: Header) => ({
	title: said(header.title),
	subtitle: said(header.subtitle),
	source: said(header.source),
});

/** How tall a header is, with the room under it; nothing for a chart with none. */
export function headerHeight(header: Header): number {
	const { title, subtitle } = linesOf(header);
	const lines =
		(title === undefined ? 0 : TITLE_LINE) + (subtitle === undefined ? 0 : SUBTITLE_LINE);
	return lines === 0 ? 0 : lines + HEADER_GAP;
}

/** The room the source line takes at the bottom; nothing for a chart with none. */
const footHeight = (header: Header) => (linesOf(header).source === undefined ? 0 : SOURCE_ROOM);

/** The room a header and a source take between them: what a picture is taller by than its content. */
export const aroundHeight = (header: Header) => headerHeight(header) + footHeight(header);

/**
 * The room between the header and the source line, the picture's full width: where a chart with
 * no axis down its side (rows lying down, a grid of panels) lays itself out.
 */
export function contentBox(env: Env, header: Header): Box {
	const top = headerHeight(header);
	return {
		x: 0,
		y: top,
		width: env.width,
		height: Math.max(0, env.height - top - footHeight(header)),
	};
}

/** A plot lower than this has no room for marks worth reading. */
export const LEAST_PLOT = 24;

/** Whether a plot has room for marks worth reading, across and down. */
export const roomy = (plot: Box) => plot.width >= LEAST_PLOT && plot.height >= LEAST_PLOT;

/**
 * A chart with no room for a plot, or with nothing to draw: its header alone, and still what it
 * would show, in words. Every kind bends the same way when it is given too little room. Given a
 * reason it draws nothing (no rows, every value missing), it says it where the plot would be, in
 * one muted line, whole or not at all: for want of room it says nothing there, as there is no
 * room to say it.
 */
export function bare(env: Env, header: Header, summary: string, reason?: string): Scene {
	const box = contentBox(env, header);
	return {
		width: env.width,
		height: env.height,
		plot: { ...box, width: Math.max(1, box.width), height: Math.max(1, box.height) },
		summary,
		nodes: [...headerNodes(env, header), ...reasonNodes(reason, box, env)],
	};
}

/**
 * Why a chart draws nothing (`bare`'s reason), in the order every kind asks it: it was given no
 * rows, its values make no whole, every value is missing, none is above zero; else it has
 * something to draw and no room for it. A kind leaves out what it does not ask.
 */
export function whyBare(
	has: { rows: boolean; whole?: boolean; values?: boolean; above?: boolean },
	words: AllWords,
): string {
	if (!has.rows) return words.noRows;
	if (has.whole === false) return words.notWhole;
	if (has.values === false) return words.everyMissing;
	return has.above === false ? words.noneAbove : words.noRoom;
}

/**
 * Why a chart draws nothing, as one line of the house's small grey words at the top of the
 * room under its header, whole: a reason cut short says nothing a reader can trust. Nothing for
 * no reason, or no room for the whole line; the summary still says it.
 */
function reasonNodes(reason: string | undefined, box: Box, env: Env): SceneNode[] {
	if (reason === undefined || box.height < LINE.tick) return [];
	if (!fitsWhole(reason, box.width, TEXT.tick, env.measure)) return [];
	return [
		{
			kind: "text",
			part: "more",
			x: box.x,
			y: box.y + LINE.tick / 2,
			text: reason,
			...TEXT.tick,
			baseline: "middle",
		},
	];
}

/** The title and subtitle at the top left, and the source at the bottom left. */
export function headerNodes(env: Env, header: Header): SceneNode[] {
	const line = (text: string, y: number, font: (typeof TEXT)["title" | "subtitle" | "source"]) => ({
		kind: "text" as const,
		part: "header" as const,
		x: 0,
		y,
		...fitted(text, env.width, font, env.measure),
		baseline: "hanging" as const,
		...font,
	});
	const { title, subtitle, source } = linesOf(header);
	const under = title === undefined ? 0 : TITLE_LINE;
	const foot = env.height - TEXT.source.size - EDGE;
	return [
		...(title === undefined ? [] : [line(title, EDGE / 2, TEXT.title)]),
		...(subtitle === undefined ? [] : [line(subtitle, under + EDGE, TEXT.subtitle)]),
		...(source === undefined ? [] : [line(source, foot, TEXT.source)]),
	];
}

export type Margins = { top?: number; left: number; right: number; bottom: number };

/**
 * The plot's box: the chart's size less its header, its source line and the margins. Never
 * smaller than a pixel a side, so a chart in no room at all still lays out.
 */
export function plotBox(env: Env, header: Header, margins: Margins): Box {
	// With nothing above it, the plot still starts a little down: the top tick's number is centred
	// on the top line, and half of it sits above.
	const top = Math.max(TOP_INSET, headerHeight(header) + (margins.top ?? 0));
	const bottom = margins.bottom + footHeight(header);
	return {
		x: margins.left,
		y: top,
		width: Math.max(1, env.width - margins.left - margins.right),
		height: Math.max(1, env.height - top - bottom),
	};
}
