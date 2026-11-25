import { exactText } from "../data/digits";
import type { Percent } from "../data/format";
import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { SWATCH_ROOM } from "../marks/legend";
import type { Box } from "../scene/types";
import { type Font, widest } from "../text/measure";
import { LINE, SPACE, TEXT } from "../theme";
import { partText, type Slice, type UnseenPart, type Whole } from "./parts-data";

// The rows under the bar: a small table naming parts the bar does not label, one row each: a
// swatch, the name, the value, the share. Names sit at the left; the numbers are right-aligned
// in two columns, so they read down. A part with no segment has no swatch, and says why in the
// share's column. The table is as wide as its words, never past the bar. The total, when it is
// the whole's, is written at the right of its first line.

/** A row of the table: a segment of the bar, or a part given with none. */
export type TableRow = { slice: Slice } | { unseen: UnseenPart };

/** What a row's words are written with. */
export type Says = { measure: Measure; percent: Percent; words: AllWords };

/**
 * A row's words: its key (none for a part not drawn, which no mark may carry), the part not
 * drawn and why it has no segment, its name, its value and its share, each with its font.
 */
export type RowWords = {
	key: string | undefined;
	slice: Slice | undefined;
	unseen: UnseenPart | undefined;
	name: string;
	value: { text: string; style: Style };
	share: { text: string; style: Style };
};

/** How a number in the table is set: a value quiet, a share with a value's weight. */
export type Style = (typeof TEXT)["tick" | "value"];

/** The room between the names' column and the values', and between the values' and the shares'. */
const COLUMNS = { name: SPACE.names, value: SPACE.value + 3 };
/** The height one row takes: a legend's line. */
export const ROW_LINE = LINE.name;
/** The least width a cut name is given: a letter or two and its ellipsis. */
const LEAST_NAME = 2 * TEXT.name.size;

/**
 * A row's words, as the picture writes them. A part of zero has a share of none only when the
 * parts have a whole (`shared`); with none, its value alone says why it has no segment. A part
 * with no value says, when there are shares, that they leave it out.
 */
export function wordsOf(row: TableRow, says: Says, shared: boolean): RowWords {
	const quiet = TEXT.tick;
	if ("slice" in row) {
		const { slice } = row;
		return {
			key: slice.key,
			slice,
			unseen: undefined,
			name: slice.label,
			value: { text: slice.text, style: quiet },
			share: { text: slice.percent, style: TEXT.value },
		};
	}
	const { unseen } = row;
	const { part, why } = unseen;
	// A part with no value has none to write.
	const value = why === "none" ? "" : partText(part, part.value ?? 0, says.measure);
	return {
		key: undefined,
		slice: undefined,
		unseen,
		name: part.label,
		value: { text: value, style: quiet },
		share: { text: shareSaid(why, says, shared), style: why === "zero" ? TEXT.value : quiet },
	};
}

/** What a part with no mark says where its share would be, by why it has none. */
function shareSaid(why: UnseenPart["why"], says: Says, shared: boolean): string {
	if (why === "small") return says.words.tooSmall;
	if (why === "below") return says.words.belowZero;
	if (why === "zero") return shared ? says.percent(0) : "";
	return shared ? says.words.unshared : says.words.unvalued;
}

/** Each row's words in a draw (`wordsOf`), by its row. */
export type RowsSaid = (row: TableRow) => RowWords;

/**
 * Each row's words, written once a draw: every plan tried lays its table out from rows that are
 * the same slices and parts, so a part's value is written once however many plans are tried.
 */
export function rowsSaid(says: Says, shared: boolean): RowsSaid {
	const said = new Map<Slice | UnseenPart, RowWords>();
	return (row) => {
		const of = "slice" in row ? row.slice : row.unseen;
		const known = said.get(of);
		if (known !== undefined) return known;
		const words = wordsOf(row, says, shared);
		said.set(of, words);
		return words;
	};
}

/**
 * Where the table's columns are: the names' start and width, and the right edges of the values
 * and the shares; a column left out has none.
 */
export type Columns = { name: number; nameWidth: number; value?: number; share?: number };

/** The widest of some rows' texts, each in its own font. */
const widestOf = (texts: readonly { text: string; style: Font }[], env: Env) =>
	Math.ceil(texts.reduce((most, t) => Math.max(most, env.measure(t.text, t.style)), 0));

/** The columns of numbers a table may keep, most first: values and shares, then shares, then none. */
const KEEPS = [
	{ value: true, share: true },
	{ value: false, share: true },
	{ value: false, share: false },
] as const;

/**
 * The table's columns for some rows in a width from `x`: the names as wide as the widest, cut
 * to the room the numbers leave them. With too little room for a cut name, the values give way,
 * then the shares; nothing when not even the names fit.
 */
export function columnsOf(
	rows: readonly RowWords[],
	at: { x: number; width: number; env: Env },
): Columns | undefined {
	const { env } = at;
	const values = widestOf(
		rows.map((r) => r.value),
		env,
	);
	const shares = widestOf(
		rows.map((r) => r.share),
		env,
	);
	const names = Math.ceil(
		widest(
			rows.map((r) => r.name),
			TEXT.name,
			env.measure,
		),
	);
	const name = at.x + SWATCH_ROOM;
	return KEEPS.flatMap((keep) => {
		const numbers =
			(keep.value ? COLUMNS.name + values : 0) +
			(keep.share ? (keep.value ? COLUMNS.value : COLUMNS.name) + shares : 0);
		const nameWidth = Math.min(names, at.width - SWATCH_ROOM - numbers);
		if (nameWidth < Math.min(names, LEAST_NAME)) return [];
		const value = name + nameWidth + COLUMNS.name + values;
		const share = (keep.value ? value + COLUMNS.value : name + nameWidth + COLUMNS.name) + shares;
		return [
			{ name, nameWidth, ...(keep.value ? { value } : {}), ...(keep.share ? { share } : {}) },
		];
	})[0];
}

/** The table under the bar: its rows' words and heights, its columns, and the rows it had no room for. */
export type Table = {
	rows: readonly { words: RowWords; y: number }[];
	columns: Columns;
	/** The rows there was no room for, named or counted on one line at `moreY`. */
	left: readonly RowWords[];
	moreY: number;
};

/**
 * What goes under the bar is placed in: the content's box, what its words are written with, and
 * each row's words, written once a draw (`rowsSaid`).
 */
export type Under = { box: Box; says: Says; env: Env; whole: Whole; words: RowsSaid };

/** The table under the bar from `y`: as many rows as fit, the last place given to a line for the rest. */
export function tableOf(
	rows: readonly TableRow[],
	at: Under & { columns: Columns | undefined; y: number },
): Table | undefined {
	const { columns, y } = at;
	if (rows.length === 0 || columns === undefined) return undefined;
	const fit = Math.floor((at.box.y + at.box.height - y) / ROW_LINE);
	const shown = rows.length <= fit ? rows.length : Math.max(0, fit - 1);
	const all = rows.map((r) => at.words(r));
	return {
		rows: all.slice(0, shown).map((words, i) => ({ words, y: y + (i + 0.5) * ROW_LINE })),
		columns,
		left: all.slice(shown),
		moreY: y + (shown + 0.5) * ROW_LINE,
	};
}

/** Where the table's words end across its first line; nothing for no table. */
function tableEnd(table: Table | undefined): number | undefined {
	if (table === undefined) return undefined;
	const { columns } = table;
	// With no row drawn, its first line names or counts the rows: as wide as the whole table.
	if (table.rows.length === 0) return Number.POSITIVE_INFINITY;
	return columns.share ?? columns.value ?? columns.name + columns.nameWidth;
}

/**
 * Where the total is written: under the bar's right end, right-aligned, on the table's first
 * line when the table leaves it room. Only when every part given has a value of zero or more:
 * else the parts drawn are not the whole, and their sum is no total.
 */
export function totalOf(table: Table | undefined, at: Under & { y: number }) {
	const { whole, box, y } = at;
	if (whole.total === null || !whole.complete || y + ROW_LINE / 2 > box.y + box.height) return;
	const text = at.says.words.total(
		exactText(whole.total.value, whole.total.digits, at.says.measure),
	);
	const right = box.x + box.width;
	const left = right - at.env.measure(text, TEXT.tick);
	const end = tableEnd(table);
	const clear = end === undefined || end + 2 * SPACE.ticks <= left;
	return clear && left >= box.x ? { x: right, y } : undefined;
}
