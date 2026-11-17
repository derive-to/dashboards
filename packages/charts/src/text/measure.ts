// A layout needs the width of a label before anything is drawn, and it needs the same width
// on a server as in a browser, or the two would lay a chart out differently. So width is an
// argument: `tableMeasure` reads a table of widths and needs no DOM; a browser can pass one
// that asks a canvas.

/** How a text is set: its size in pixels and its weight. */
export type Font = { size: number; weight?: number };

/** The width of a text in pixels, set in a font. */
export type TextMeasurer = (text: string, font: Font) => number;

/**
 * Advance widths of a grotesque sans (Helvetica's metrics), in thousandths of an em. System UI
 * faces (San Francisco, Segoe, Roboto, Inter) sit within a few percent of these.
 */
const WIDTHS: Readonly<Record<string, number>> = {
	" ": 278,
	"!": 278,
	'"': 355,
	"#": 556,
	$: 556,
	"%": 889,
	"&": 667,
	"'": 191,
	"(": 333,
	")": 333,
	"*": 389,
	"+": 584,
	",": 278,
	"-": 333,
	".": 278,
	"/": 278,
	":": 278,
	";": 278,
	"<": 584,
	"=": 584,
	">": 584,
	"?": 556,
	"@": 1015,
	"[": 278,
	"]": 278,
	_: 556,
	"·": 278,
	"–": 556,
	"—": 1000,
	"…": 1000,
	"’": 222,
	"€": 556,
	"£": 556,
	"°": 400,
	"↑": 600,
	"↓": 600,
	"→": 1000,
	"×": 584,
	"−": 584,
};

/** Runs of letters by width, so the table stays short. */
const RUNS: readonly (readonly [string, number])[] = [
	["0123456789", 556],
	["abdeghnopqu", 556],
	["cksvxyz", 500],
	["fjt", 278],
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

/** Bold runs wider; the margin keeps a label that fits by the table fitting in a real face. */
const BOLD = 1.07;
const MARGIN = 1.04;

/** Measures by the table of widths: the same answer everywhere, with no DOM. */
export const tableMeasure: TextMeasurer = (text, font) => {
	let units = 0;
	for (const char of text) units += BY_CHAR.get(char) ?? fallback(char);
	const bold = (font.weight ?? 400) >= 600 ? BOLD : 1;
	return (units / 1000) * font.size * bold * MARGIN;
};

const SLACK = 0.01;

/**
 * A text cut to a width, ending in an ellipsis when it was cut; the whole text when it fits.
 * Never cut to fewer than two characters: a label that cannot say that much is left out by its
 * layout instead.
 */
export function fitText(text: string, width: number, font: Font, measure: TextMeasurer): string {
	// A text measured to fit exactly must not be cut by a rounding error in the sum it was fitted to.
	if (measure(text, font) <= width + SLACK) return text;
	const chars = [...text];
	let keep = chars.length - 1;
	while (keep > 2 && measure(`${chars.slice(0, keep).join("").trimEnd()}…`, font) > width + SLACK)
		keep--;
	return `${chars.slice(0, keep).join("").trimEnd()}…`;
}
