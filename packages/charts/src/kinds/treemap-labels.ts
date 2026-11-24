import type { Percent } from "../data/format";
import type { Env } from "../data/types";
import type { AllWords } from "../data/words";
import { fitOrNone, keepsLetters } from "../text/measure";
import { LINE, SPACE, TEXT } from "../theme";
import type { Cell } from "./treemap-layout";

// What a cell writes inside itself, in tiers by its room: its name over its value and its share
// of the whole; else its name over its value; else its name alone; else nothing. A name too long
// for one line is broken between its words over a few lines before it is ever cut, and a name
// cut keeps its first letters and its whole as its title, unless another reads alike. The words sit at the cell's top left,
// kept off every edge by the room a number keeps from its bar, so no word ever runs out of its
// cell or touches its edge. A cell that writes nothing is still found by a pointer.

/** The room kept between a cell's edge and its words, on every side. */
export const PAD = SPACE.value;

/** The most lines a name is broken over: past that a cell is a paragraph, not a label. */
const NAME_LINES = 3;

/** One line of a name: its words, and the whole name when this line was cut short. */
type NameLine = { text: string; full?: string };

/** A cell's words: its name over some lines, and under them its value and share when they have room. */
export type Label = {
	name: readonly NameLine[];
	value?: string;
	share?: string;
};

/**
 * What a cell's words are written with: where it is drawn, the percent writer, and Other's name
 * with how many parts it holds ("Other (16)").
 */
export type LabelRule = { env: Env; percent: Percent; words: Pick<AllWords, "holds"> };

/** A name broken over lines, and whether all of it is there. */
type Wrapped = { lines: NameLine[]; whole: boolean };

/**
 * How far under the top of a name of some lines its value line stands: a name's lines are a
 * pair's line apart, and its value a name's line under the last, so the air between them says
 * where a name that ends in a number stops and its value starts.
 */
export const valueTop = (lines: number) => (lines - 1) * LINE.pair + LINE.name;

/** How many lines of a name a cell has room for, with a value line under them or alone. */
const linesIn = (height: number, under: boolean) =>
	Math.max(
		0,
		Math.floor((height - 2 * PAD - TEXT.name.size - (under ? LINE.name : 0)) / LINE.pair) + 1,
	);

/** A name's words in lines no wider than the room, each line as many words as fit; a word wider than the room is a line alone. */
function broken(name: string, room: number, env: Env): string[] {
	const fits = (text: string) => env.measure(text, TEXT.name) <= room;
	const lines: string[] = [];
	for (const word of name.split(" ").filter((one) => one !== "")) {
		const last = lines.at(-1);
		if (last !== undefined && fits(`${last} ${word}`)) lines[lines.length - 1] = `${last} ${word}`;
		else lines.push(word);
	}
	return lines;
}

/**
 * A name over at most `most` lines of the room's width: whole when it fits so; else the lines
 * up to the first that does not fit, that one cut to the room with the rest of the name after
 * it, while its first letters still read; else nothing.
 */
function wrapped(name: string, room: number, at: { most: number; env: Env }): Wrapped | undefined {
	const { env } = at;
	const lines = broken(name, room, env);
	if (lines.length === 0) return undefined;
	const over = lines.findIndex((line) => env.measure(line, TEXT.name) > room);
	const cutAt = Math.min(at.most, over === -1 ? lines.length : over + 1) - 1;
	if (cutAt === lines.length - 1 && over === -1)
		return { lines: lines.map((text) => ({ text })), whole: true };
	if (cutAt < 0) return undefined;
	const rest = lines.slice(cutAt).join(" ");
	const cut = fitOrNone(rest, { width: room, font: TEXT.name, measure: env.measure });
	if (cut === undefined || !keepsLetters(cut)) return undefined;
	const kept = lines.slice(0, cutAt).map((text) => ({ text }));
	return { lines: [...kept, { text: cut, full: name }], whole: false };
}

/** The line under a name: the value and its share when both fit, the value alone when only it does. */
function valueLine(cell: Cell, room: number, at: LabelRule): Pick<Label, "value" | "share"> {
	const wide = at.env.measure(cell.text, TEXT.value);
	const share = at.percent(cell.share);
	const both = wide + SPACE.value + at.env.measure(share, TEXT.name);
	if (both <= room) return { value: cell.text, share };
	return wide <= room ? { value: cell.text } : {};
}

/**
 * Some words for a name in a cell's room. The name whole with the value line under it; else the
 * name whole alone; else the name cut, with the value line under it where there is a line for
 * it; else nothing.
 */
function labelFor(name: string, cell: Cell, at: LabelRule): Label | undefined {
	const { env } = at;
	const room = cell.box.width - 2 * PAD;
	const most = linesIn(cell.box.height, false);
	if (most === 0 || room <= 0 || name === "") return undefined;
	const over = linesIn(cell.box.height, true);
	const under =
		over > 0 ? wrapped(name, room, { most: Math.min(over, NAME_LINES), env }) : undefined;
	if (under?.whole === true) return { name: under.lines, ...valueLine(cell, room, at) };
	const alone = wrapped(name, room, { most: Math.min(most, NAME_LINES), env });
	return alone?.whole === true || under === undefined
		? aloneOf(alone)
		: { name: under.lines, ...valueLine(cell, room, at) };
}

/** Whether a label writes its name whole: no line of it is cut. */
const whole = (label: Label | undefined) =>
	label?.name.every((line) => line.full === undefined) === true;

/**
 * A cell's words for its room. Other says how many parts it holds ("Other (16)") when that
 * fits whole, over lines too; else its name alone.
 */
function labelOf(cell: Cell, at: LabelRule): Label | undefined {
	if (cell.held.length === 0) return labelFor(cell.label, cell, at);
	const holds = labelFor(at.words.holds(cell.held.length), cell, at);
	return whole(holds) ? holds : labelFor(cell.label, cell, at);
}

/** A name alone, as its words: nothing when it has none. */
const aloneOf = (alone: Wrapped | undefined): Label | undefined =>
	alone === undefined ? undefined : { name: alone.lines };

/** The line a cell's name was cut on, when it was cut. */
const cutOf = (label: Label | undefined) =>
	label?.name.find((line) => line.full !== undefined)?.text;

/**
 * Every cell's words for its room, by the first tier that fits. Two names cut to read alike
 * ("Acco…" for two accounts) name neither, so such cells write nothing and a pointer reads them.
 */
export function labelsOf(cells: readonly Cell[], at: LabelRule): (Label | undefined)[] {
	const labels = cells.map((cell) => labelOf(cell, at));
	const counts = new Map<string, number>();
	for (const cut of labels.map((label) => cutOf(label))) {
		if (cut !== undefined) counts.set(cut, (counts.get(cut) ?? 0) + 1);
	}
	return labels.map((label) => {
		const cut = cutOf(label);
		return cut !== undefined && (counts.get(cut) ?? 0) > 1 ? undefined : label;
	});
}
