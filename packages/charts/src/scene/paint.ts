import type { Fill, Paint } from "./types";

// The colours a scene names. Marks name tokens, never colours: the page's stylesheet says what
// `--dd-ink` is, so one scene is right in a light and a dark theme, and a host restyles a chart
// with CSS alone. The names are the ones the Derive Dashboards stylesheet already defines, which
// is why the hairline is `--dd-line` and bad is `--dd-danger`.

export const INK: Paint = "--dd-ink";
export const MUTED: Paint = "--dd-muted";
/** Hairlines: the grid, a row's rule. */
export const RULE: Paint = "--dd-line";
export const SURFACE: Paint = "--dd-surface";
/** The quiet grey of what is not the point: Other, and marks out of focus. */
export const OTHER: Paint = "--dd-other";
export const GOOD: Paint = "--dd-good";
/** The palette's colours, `--dd-series-1` to `--dd-series-6`: a place in it is a slot. */
export const PALETTE = 6;
export const BAD: Paint = "--dd-danger";

/** A paint as a CSS colour: a token's variable on a page, or its colour in a theme that is given. */
export const paintCss = (paint: Paint, theme?: Readonly<Record<string, string>>): string =>
	paint.startsWith("--") ? (theme?.[paint] ?? `var(${paint})`) : paint;

/**
 * The one colour a fill is of: its own, a fade's, a tint's, or the colour a blend starts from. What a
 * tooltip's swatch and a law read a mark's colour as.
 */
export function fillPaint(fill: Fill): Paint {
	if (typeof fill === "string") return fill;
	if ("stripe" in fill) return fill.stripe;
	if ("tint" in fill) return fill.tint;
	return "fade" in fill ? fill.fade : fill.blend[0];
}
