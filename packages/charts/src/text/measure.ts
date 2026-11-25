// A layout needs the width of a label before anything is drawn, and it needs the same width
// on a server as in a browser, or the two would lay a chart out differently. So width is an
// argument: `tableMeasure` reads a table of widths and needs no DOM; a browser can pass one
// that asks a canvas.

/** How a text is set: its size in pixels and its weight. */
export type Font = { size: number; weight?: number };

/** The width of a text in pixels, set in a font. */
export type TextMeasurer = (text: string, font: Font) => number;

/**
 * Advance widths in thousandths of an em: a grotesque sans (Helvetica's metrics), widened where
 * the system faces are wider. Digits are the width of tabular figures, which is how a chart sets
 * them. Checked against San Francisco; Segoe and Roboto run a little narrower, so a label that
 * fits by this table fits in them too.
 */
const WIDTHS: Readonly<Record<string, number>> = {
	" ": 278,
	"!": 278,
	'"': 405,
	"#": 610,
	$: 610,
	"%": 889,
	"&": 667,
	"'": 255,
	"(": 333,
	")": 333,
	"*": 389,
	"+": 584,
	",": 278,
	"-": 430,
	".": 278,
	"/": 278,
	":": 278,
	";": 278,
	"<": 584,
	"=": 584,
	">": 584,
	"?": 556,
	"@": 1015,
	"[": 325,
	"]": 325,
	_: 556,
	"·": 278,
	"–": 556,
	"—": 1000,
	"…": 1000,
	// The marks that say which way what is beside them reads set nothing: left to right, right
	// to left, and those that open and close an isolate around a name (`isolated`).
	"\u200E": 0,
	"\u200F": 0,
	"\u2066": 0,
	"\u2067": 0,
	"\u2068": 0,
	"\u2069": 0,
	"\u2265": 584,
	"’": 222,
	"€": 610,
	"£": 610,
	"°": 400,
	"↑": 790,
	"↓": 790,
	"→": 1000,
	"×": 584,
	"−": 584,
};

/** Runs of letters by width, so the table stays short. */
const RUNS: readonly (readonly [string, number])[] = [
	["0123456789", 610],
	["abdeghnopqu", 556],
	["cksvxyz", 500],
	["ft", 305],
	["j", 278],
	["il", 222],
	["r", 333],
	["m", 833],
	["w", 722],
	["ABEKPSVXY", 667],
	["CDHNRU", 722],
	["FTZ", 611],
	["GOQ", 778],
	["I", 278],
	["J", 500],
	["L", 556],
	["M", 833],
	["W", 944],
];

const BY_CHAR: ReadonlyMap<string, number> = new Map([
	...Object.entries(WIDTHS),
	...RUNS.flatMap(([letters, width]) => Array.from(letters, (c): [string, number] => [c, width])),
]);

/** A character the table does not hold: a wide one (CJK, emoji) takes a full em, any other a letter's width. */
const fallback = (char: string) => ((char.codePointAt(0) ?? 0) >= 0x2e80 ? 1000 : 556);

/**
 * Heavier weights run wider. The margin covers what the table leaves out (kerning, a face a few
 * percent wider), so a label that fits by the table fits when drawn.
 */
const MEDIUM = 1.035;
const BOLD = 1.07;
const MARGIN = 1.08;

const weightOf = (weight: number) => (weight >= 600 ? BOLD : weight >= 500 ? MEDIUM : 1);

/** Measures by the table of widths: the same answer everywhere, with no DOM. */
export const tableMeasure: TextMeasurer = (text, font) => {
	let units = 0;
	for (const char of text) units += BY_CHAR.get(char) ?? fallback(char);
	return (units / 1000) * font.size * weightOf(font.weight ?? 400) * MARGIN;
};

/** The widest of some texts in a font; nothing for none. Not a spread: a long list would not fit on the stack. */
export function widest(texts: readonly string[], font: Font, measure: TextMeasurer): number {
	return texts.reduce((most, text) => Math.max(most, measure(text, font)), 0);
}

const SLACK = 0.01;

/**
 * Whether the last letter of a text is of a script read right to left (Arabic, Hebrew, Syriac,
 * Thaana, N'Ko, Adlam); digits and spaces after it do not count.
 */
const endsRightToLeft = (text: string) =>
	/[\p{sc=Arab}\p{sc=Hebr}\p{sc=Syrc}\p{sc=Thaa}\p{sc=Nkoo}\p{sc=Adlm}]\P{L}*$/u.test(text);

/**
 * The start of a text that is kept, and the ellipsis that says the rest was cut. After letters
 * read right to left the ellipsis is followed by a right-to-left mark (no width): alone at the
 * end of a line read left to right it would be set at the far right, where such a name begins,
 * and say its start was cut.
 */
function cutOff(chars: readonly string[], keep: number): string {
	const kept = chars.slice(0, keep).join("").trimEnd();
	return `${kept}…${endsRightToLeft(kept) ? "\u200F" : ""}`;
}

/**
 * Whether a text fits a width whole: what a line that is written whole or not at all asks (the
 * line naming what a chart does not draw, the reason it draws nothing). A text measured to fit
 * exactly is not refused for a rounding error in the sum it was fitted to.
 */
export const fitsWhole = (text: string, width: number, font: Font, measure: TextMeasurer) =>
	measure(text, font) <= width + SLACK;

/**
 * A text cut to a width, ending in an ellipsis when it was cut; the whole text when it fits.
 * Cut no shorter than two characters and the ellipsis (a shorter text that does not fit is cut
 * to what it has, down to the ellipsis alone), even where that is still too wide: a label
 * that must fit or go is `fitOrNone`'s.
 */
export function fitText(text: string, width: number, font: Font, measure: TextMeasurer): string {
	// A text measured to fit exactly must not be cut by a rounding error in the sum it was fitted to.
	if (measure(text, font) <= width + SLACK) return text;
	const chars = Array.from(text);
	let keep = chars.length - 1;
	while (keep > 2 && measure(cutOff(chars, keep), font) > width + SLACK) keep--;
	return cutOff(chars, keep);
}

/**
 * A text node's words for a width: the text cut to fit (`fitText`), and, when it was cut, the
 * whole of it (`full`), which the picture writes as the text's title. Every text a chart cuts
 * to fit is set through this, so no cut name is left with no way to read it whole.
 */
export function fitted(
	text: string,
	width: number,
	font: Font,
	measure: TextMeasurer,
): { text: string; full?: string } {
	const cut = fitText(text, width, font, measure);
	return { text: cut, ...wholeOf(cut, text) };
}

/** The fewest letters a name cut short keeps before its ellipsis: fewer name nothing. */
const LEAST_LETTERS = 3;

/** Whether a text cut short still names something: it keeps its first few letters before the ellipsis. */
export const keepsLetters = (cut: string) => cut.slice(0, cut.indexOf("…")).length >= LEAST_LETTERS;

/** A text node's whole text, when what it shows was cut from it; nothing for a text shown whole. */
export const wholeOf = (shown: string, whole: string): { full?: string } =>
	shown === whole ? {} : { full: whole };

/**
 * A text for a width: whole when it fits; else cut, when the width is at least `least` and the
 * cut fits (a cut never goes below two letters, so it can still be too wide); else nothing. A
 * layout that would rather leave a name out than run it over something asks this.
 */
export function fitOrNone(
	text: string,
	at: { width: number; least?: number; font: Font; measure: TextMeasurer },
): string | undefined {
	if (at.measure(text, at.font) <= at.width + SLACK) return text;
	if (at.width < (at.least ?? 0)) return undefined;
	const cut = fitText(text, at.width, at.font, at.measure);
	return at.measure(cut, at.font) <= at.width + SLACK ? cut : undefined;
}

/** Whether texts set in a row, each centred on its `x`, all clear the one before by `gap`. */
export function spaced(texts: readonly { x: number; width: number }[], gap: number): boolean {
	return texts.every((text, i) => {
		const before = texts[i - 1];
		return before === undefined || text.x - before.x >= (text.width + before.width) / 2 + gap;
	});
}
