import { paintCss, SURFACE } from "./paint";
import type { Paint, TintFill } from "./types";

// A colour laid on the surface at a strength, and the words written on it.
//
// A mark shaded by its value (a heat grid's cell, a treemap's, a calendar's day, a column) is its
// colour mixed into the surface, evenly: in OKLab, whose lightness moves as the eye sees it, so
// equal steps of value are equal steps of shade on a light surface and a dark one alike. Laid
// over the surface as a transparency, as it was before, a colour moved little at its deep end on
// white and little at its pale end on a dark surface, and needed an ease to spread its low
// values, which bunched its high ones together.
//
// The words on a tint are white or dark, whichever reads better on the colour the mark has. On a
// page the colours are the page's own tokens, so the page decides, by a rule every stylesheet
// that shows a chart carries (`TINT_WORDS_RULE`). A picture given its theme's colours decides
// the same way itself (`wordsOn`).

/**
 * The lightness (OKLab's, from 0 to 1) below which white reads better than dark on a colour.
 * Where white's contrast and a near-black's are equal (APCA) is this lightness, within two
 * hundredths, for every colour of the palette in the light theme and the dark, and for the
 * hosts' own colours tried: a hue sets how strong a cell is at a lightness, not where the words
 * on it turn.
 */
export const WORDS_TURN = 0.72;

/** The dark the words on a light tint are written in: a neutral near-black (OKLCH 0.2 0 0), as the page's ink nearly is. */
const DARK_WORDS_HEX = "#161616";
const LIGHT_WORDS = "#ffffff";

/**
 * The rule that writes words on a tint white or dark, by the lightness of the colour the page
 * gives the tint (`--dd-on`, set on each such word). Where a browser cannot read a colour's
 * lightness, the words keep the ink they are written in. Where a page's security policy drops
 * the inline style that says the tint (a `style-src` with no `'unsafe-inline'`), the words are
 * read against the surface: dark on a light one, white on a dark one, as the ink is. The
 * charts' stylesheet carries it, and a law holds it to this text.
 */
export const TINT_WORDS_RULE = `@supports (color: oklch(from red calc(l - 0.1) c h)) {
	svg text[data-on="tint"] {
		fill: oklch(from var(--dd-on, var(--dd-surface)) clamp(0.2, (${String(WORDS_TURN)} - l) * 1000000, 1) 0 0);
	}
}`;

/** How strong a tint is, as a CSS percentage. */
const percent = (strength: number) => `${String(Math.round(strength * 1000) / 10)}%`;

type Oklab = readonly [l: number, a: number, b: number];

const toLinear = (c: number) => (c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.003_130_8 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** A colour written `#rgb` or `#rrggbb` as OKLab; nothing for any other way of writing one. */
function oklabOf(color: string): Oklab | undefined {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(color.trim())?.[1];
	if (hex === undefined) return undefined;
	const full = hex.length === 3 ? hex.replaceAll(/./gu, (c) => c + c) : hex;
	const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) =>
		toLinear(Number.parseInt(full.slice(at, at + 2), 16) / 255),
	);
	const l = Math.cbrt(0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b);
	const m = Math.cbrt(0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b);
	const s = Math.cbrt(0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b);
	return [
		0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s,
		1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s,
		0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s,
	];
}

/** An OKLab colour as `#rrggbb`, each channel held to what sRGB can show. */
function hexOf([l, a, b]: Oklab): string {
	const l1 = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
	const m1 = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
	const s1 = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
	const rgb = [
		4.076_741_662_1 * l1 - 3.307_711_591_3 * m1 + 0.230_969_929_2 * s1,
		-1.268_438_004_6 * l1 + 2.609_757_401_1 * m1 - 0.341_319_396_5 * s1,
		-0.004_196_086_3 * l1 - 0.703_418_614_7 * m1 + 1.707_614_701 * s1,
	];
	return `#${rgb
		.map((c) =>
			Math.round(Math.max(0, Math.min(1, toGamma(c))) * 255)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

/** A tint's colour in OKLab, from its colour and the surface's as a theme gives them; nothing when either is not written in hex. */
function mixed(tint: TintFill, theme: Readonly<Record<string, string>>): Oklab | undefined {
	const color = oklabOf(theme[tint.tint] ?? tint.tint);
	const surface = oklabOf(theme[SURFACE] ?? "");
	if (color === undefined || surface === undefined) return undefined;
	const t = Math.max(0, Math.min(1, tint.strength));
	const between = (at: 0 | 1 | 2) => color[at] * t + surface[at] * (1 - t);
	return [between(0), between(1), between(2)];
}

/**
 * A tint as SVG paints it. On a page, its colour mixed into the page's surface in OKLab. In a
 * theme that is given, that mix worked out, as `#rrggbb` where both colours are hex, so a
 * picture with no stylesheet needs no colour function a renderer may lack; where they are not,
 * the colour laid over the theme's surface (which such a picture paints behind it) at the tint's
 * strength, as every renderer draws.
 */
export function tintPaint(
	tint: TintFill,
	paint: (paint: Paint) => string,
	theme?: Readonly<Record<string, string>>,
): { fill: string; "fill-opacity"?: number } {
	if (theme === undefined) return { fill: tintCss(tint, paint) };
	const worked = mixed(tint, theme);
	if (worked !== undefined) return { fill: hexOf(worked) };
	return { fill: paint(tint.tint), "fill-opacity": Math.max(0, Math.min(1, tint.strength)) };
}

/** A tint as a CSS colour on a page: its colour mixed into the page's surface in OKLab. */
export const tintCss = (tint: TintFill, paint: (paint: Paint) => string = paintCss) =>
	`color-mix(in oklab, ${paint(tint.tint)} ${percent(tint.strength)}, ${paint(SURFACE)})`;

/**
 * The words on a tint in a theme that is given: white below the lightness where white reads
 * better (`WORDS_TURN`), else a near-black. Nothing where the theme's colours are not hex: the
 * words then keep their own ink.
 */
export function wordsOn(
	tint: TintFill,
	theme: Readonly<Record<string, string>>,
): string | undefined {
	const worked = mixed(tint, theme);
	if (worked === undefined) return undefined;
	return worked[0] < WORDS_TURN ? LIGHT_WORDS : DARK_WORDS_HEX;
}

/** Whether a fill is a tint. */
export const isTint = (fill: unknown): fill is TintFill =>
	typeof fill === "object" && fill !== null && "tint" in fill;
