import type { Env, Header } from "../data/types";
import type { Box, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, MUTED, TYPE } from "../theme";

// The room around a plot: the chart's own title, subtitle and source, and the margins its axis
// labels were measured to need. A chart with a header carries it inside the picture, so a saved
// or shared picture says what it shows.

/** Line heights, and the room between the header and what is under it. */
const TITLE_LINE = 20;
const SUBTITLE_LINE = 18;
const HEADER_GAP = 12;
const SOURCE_ROOM = 22;
const TOP_INSET = 8;

/** How tall a header is, with the room under it; nothing for a chart with none. */
export function headerHeight(header: Header): number {
	const lines =
		(header.title === undefined ? 0 : TITLE_LINE) +
		(header.subtitle === undefined ? 0 : SUBTITLE_LINE);
	return lines === 0 ? 0 : lines + HEADER_GAP;
}

/** The title and subtitle at the top left, and the source at the bottom left. */
export function headerNodes(env: Env, header: Header): SceneNode[] {
	const line = (text: string, at: { y: number; size: number; fill: string; weight?: number }) => ({
		kind: "text" as const,
		part: "header",
		x: 0,
		text: fitText(text, env.width, at, env.measure),
		baseline: "hanging" as const,
		...at,
	});
	const title = header.title;
	const subtitle = header.subtitle;
	const source = header.source;
	return [
		...(title === undefined
			? []
			: [line(title, { y: 1, size: TYPE.title, fill: INK, weight: 600 })]),
		...(subtitle === undefined
			? []
			: [
					line(subtitle, {
						y: (title === undefined ? 0 : TITLE_LINE) + 2,
						size: TYPE.subtitle,
						fill: MUTED,
					}),
				]),
		...(source === undefined
			? []
			: [line(source, { y: env.height - TYPE.source - 2, size: TYPE.source, fill: MUTED })]),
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
	const bottom = margins.bottom + (header.source === undefined ? 0 : SOURCE_ROOM);
	return {
		x: margins.left,
		y: top,
		width: Math.max(1, env.width - margins.left - margins.right),
		height: Math.max(1, env.height - top - bottom),
	};
}
