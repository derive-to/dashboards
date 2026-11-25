import { betterWay } from "./data/format";
import type { Measure, Toned } from "./data/types";
import { BAD, GOOD, INK, MUTED, OTHER } from "./scene/paint";
import type { Corners, Paint } from "./scene/types";

// The look every kind shares: the palette, the sizes and weights of text, and the few numbers a
// bar, a line and a dot are drawn with. A kind takes these and types none of its own, so the
// house style is kept in one place. The colour tokens themselves belong to the scene.

export { INK, MUTED, OTHER, RULE, SURFACE } from "./scene/paint";

/** The palette's colours, `--dd-series-1` to `--dd-series-6`. */
export const PALETTE = 6;

/** The palette's place whose colour is green in every theme: beside good and bad it reads as good. */
export const GREEN = 2;

/**
 * How a text is set by the job it does, in every kind: a name is plain ink, the value beside
 * it carries the weight since the number is what is read, and an axis's numbers and a note are
 * small and grey; then the three lines of a header. Each holds the font a text is measured in
 * (its size in pixels, its weight) and the colour it is drawn in. This is the one owner of a
 * text's size.
 */
export const TEXT = {
	name: { size: 12, weight: 500, fill: INK },
	value: { size: 12, weight: 600, fill: INK },
	tick: { size: 11, weight: 500, fill: MUTED },
	title: { size: 15, weight: 600, fill: INK },
	subtitle: { size: 12.5, fill: MUTED },
	source: { size: 11, fill: MUTED },
} as const;

/**
 * The room one line of a text takes, its air included, so text is stacked the same way in
 * every place: a header's two lines, a row of names (a legend's), two labels stacked at a
 * line's end, and a line of the small grey text (a note, an axis's numbers, a source). Each
 * follows its text's size.
 */
export const LINE = {
	title: TEXT.title.size + 5,
	subtitle: TEXT.subtitle.size + 5.5,
	name: TEXT.name.size + 6,
	pair: TEXT.name.size + 3,
	tick: TEXT.tick.size + 3,
	source: TEXT.source.size + 3,
} as const;

/**
 * The few numbers the look is made of, so every kind draws the same bar, line and dot: a bar's
 * corner at its data end; a line's width, and a context line's; the hair of surface that
 * parts two marks that touch (segments of a stack, bins, cells), the wider gap that parts the
 * fills one whole is cut into (a treemap's cells, a parts bar's segments), so a whole of many
 * parts still reads as its parts, and the least a mark with a
 * value is drawn at (a column's height, a cell's side), so a value is never drawn as nothing; the surface ring that parts a
 * dot from what is under it, and a hollow dot's own stroke; how strong the zero line is; how
 * faint a mark that is not the point is drawn (a period still running, a comparison), and how
 * strong a band's tint, a partial fill and a background wash are; how strong the hue is in a
 * gridline is beside a border in the same colour, so a host's heavy border leaves a plot quiet; how strong the hue is in a
 * heat grid's palest cell and its deepest (with its number on it, in the palette's first two
 * colours, in any of them, and in each of the six by its place, and with no number), and the power a cell's shade is eased by on
 * the way there (`marks/shade.ts`); and the dashes: of a line the data is read against, of a
 * marked moment (finer, since it marks a time and not a value), of the comparison period's
 * line, and of a step into or out of a period that is not whole.
 */
export const MARK = {
	round: 3,
	line: 2,
	context: 1.5,
	hair: 1,
	parting: 2,
	least: 0.5,
	ring: 1.5,
	hollow: 2,
	zero: 0.4,
	faint: 0.88,
	areaFill: 0.3,
	grid: 0.6,
	palest: 0.08,
	deepest: 0.72,
	deepestAny: 0.44,
	deepestBy: [0.72, 0.72, 0.64, 0.56, 0.56, 0.44],
	deepestBare: 0.9,
	heatEase: 0.6,
	partialFill: 0.55,
	wash: 0.2,
	dash: "4 4",
	moment: "2 3",
	before: "2 4",
	step: "1 5",
	repeat: "6 3",
} as const;

/** A bar's corners, clockwise from the top left: rounded at its data end, square where it stands. */
export function roundedEnd(end: "up" | "down" | "right" | "left"): Corners {
	const r = MARK.round;
	if (end === "up") return [r, r, 0, 0];
	if (end === "down") return [0, 0, r, r];
	return end === "right" ? [0, r, r, 0] : [r, 0, 0, r];
}

/**
 * The room kept between things, in pixels: two labels along an axis; the names and the marks
 * beside them; a bar's end and its number; a plot and the labels under it; an axis's numbers
 * and the plot beside them.
 */
export const SPACE = { ticks: 12, names: 12, value: 7, under: 9, gutter: 8 } as const;

/** A series' colour by its place in a list of colours; the quiet grey where the list has none. */
export const paintAt = (paints: readonly Paint[], place: number): Paint => paints[place] ?? OTHER;

/**
 * The colour of a change, by the way it is written as having gone (above zero for up, below
 * for down, zero for no change): good or bad by the way its measure says is better. A measure
 * that says neither way is better takes `own`, the chart's own colour: no kind guesses that up
 * is good. A change that reads as no change, in a chart that does colour good and bad, is the
 * neutral grey. Every kind colours a change through this, with the sign it read once
 * (`changeWritten`), so none colours what its own number shows as zero. Which way is better is
 * `betterWay`'s to say, as it is for the words about a change.
 */
export function signPaint(sign: number, measure: Pick<Measure, "better">, own: Paint): Paint {
	if (measure.better === undefined) return own;
	const way = betterWay(sign, measure);
	if (way === 0) return MUTED;
	return way > 0 ? GOOD : BAD;
}

/**
 * Whether each colour repeats one an earlier thing wears: past the palette, such a thing wears
 * a second cue, its line dashed or its shape hollow (`MARK.repeat`), so no two things are told
 * apart by colour alone. Other's grey tells nothing apart, and is never cued.
 */
export function repeatsOf(paints: readonly Paint[]): boolean[] {
	const seen = new Set<Paint>();
	return paints.map((paint) => {
		const again = paint !== OTHER && seen.has(paint);
		seen.add(paint);
		return again;
	});
}

/** The palette's colour at a place. */
export const seriesPaint = (place: number): Paint => `--dd-series-${String(placeOf(place) + 1)}`;

/**
 * A slot's place in the palette: whole, and from zero up, whatever number the slot is; the
 * first place for a slot that is not a number.
 */
const placeOf = (slot: number) =>
	Number.isFinite(slot) ? ((Math.floor(slot) % PALETTE) + PALETTE) % PALETTE : 0;

/**
 * The colour a thing brings with it, in every kind: its own colour, which a host gave it and
 * which wins; else the quiet grey when it is Other; nothing when it is to be painted from the
 * palette. The dashboards' other charts paint by the same rule.
 */
export function ownPaint(thing: { other?: boolean; color?: string }): Paint | undefined {
	return thing.color ?? (thing.other === true ? OTHER : undefined);
}

/**
 * Each thing's colour, in the things' order: its own, else Other's quiet grey, else the
 * palette's at its place. With `own` (a chart whose things wear one colour unless they ask for
 * another: ranked bars), a thing that asks for no place wears `own`, and only those with a
 * slot take places.
 */
export function paintsOf(things: readonly Toned[], own?: Paint): Paint[] {
	const places = placesOf(things, own === undefined);
	return things.map((thing, i) => {
		const place = places.get(i);
		return ownPaint(thing) ?? (place === undefined ? (own ?? seriesPaint(0)) : seriesPaint(place));
	});
}

/** Whether a thing is painted from the palette, and whether it holds a place there by its slot. */
const paletted = (thing: Toned) => thing.color === undefined && thing.other !== true;
const slotted = (thing: Toned) => thing.other !== true && thing.slot !== undefined;

/**
 * Each thing's place in the palette, by its place in the list. A thing takes its slot's
 * place. Two slots a palette apart would take the same one, so the lowest slot keeps it (a
 * value the model declares before one placed later, whatever order they are drawn in) and the
 * other takes the first place still free, as a thing with no slot does when `all` are placed.
 * A thing with its own colour still holds its slot's place, so no other is given the colour
 * it would have worn. Only past the palette's six do two things share a colour, and then the later wears a second cue (`repeatsOf`). The same rule
 * as the dashboards' own tiles, so a value wears one colour on every tile.
 */
function placesOf(things: readonly Toned[], all: boolean): Map<number, number> {
	const places = new Map<number, number>();
	const taken = new Set<number>();
	const take = (at: number, place: number) => {
		places.set(at, place);
		taken.add(place);
	};
	const free = () => Array.from({ length: PALETTE }, (_v, i) => i).find((i) => !taken.has(i));
	// A slot that is not a number ranks as the first, so the order never hangs on it.
	const bySlot = things
		.flatMap((s, at) => (slotted(s) && s.slot !== undefined ? [{ at, slot: s.slot }] : []))
		.map((one) => ({ ...one, rank: Number.isNaN(one.slot) ? 0 : one.slot }))
		.toSorted((a, b) => a.rank - b.rank);
	const waiting = bySlot.filter(({ at, slot }) => {
		if (taken.has(placeOf(slot))) return true;
		take(at, placeOf(slot));
		return false;
	});
	for (const { at, slot } of waiting) take(at, free() ?? placeOf(slot));
	// A thing with no slot takes what is left; past the palette, the places go round again.
	const unslotted = things.flatMap((s, at) =>
		all && paletted(s) && s.slot === undefined ? [at] : [],
	);
	for (const [n, at] of unslotted.entries()) take(at, free() ?? n);
	return places;
}

/** The library's own themes: every token a scene names, as a colour. */
export const THEMES = {
	light: {
		"--dd-surface": "#ffffff",
		"--dd-ink": "#111620",
		"--dd-muted": "#646974",
		"--dd-line": "#e2e4e8",
		"--dd-other": "#737984",
		"--dd-good": "#19793f",
		"--dd-danger": "#c0282d",
		"--dd-series-1": "#1d5fd3",
		"--dd-series-2": "#eb6834",
		"--dd-series-3": "#1da766",
		"--dd-series-4": "#8986fa",
		"--dd-series-5": "#ee58c0",
		"--dd-series-6": "#33477f",
	},
	dark: {
		"--dd-surface": "#13151b",
		"--dd-ink": "#eef0f4",
		"--dd-muted": "#969ba6",
		"--dd-line": "#262a32",
		"--dd-other": "#7b818d",
		"--dd-good": "#4fd487",
		"--dd-danger": "#f47c7c",
		"--dd-series-1": "#5589f2",
		"--dd-series-2": "#eb6834",
		"--dd-series-3": "#1baf7a",
		"--dd-series-4": "#b7a1f7",
		"--dd-series-5": "#ea8dcc",
		"--dd-series-6": "#d5dcf7",
	},
} as const satisfies Record<string, Readonly<Record<string, string>>>;
