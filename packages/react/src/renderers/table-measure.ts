import {
	displayOf,
	isMark,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { isValue } from "../columns";
import { formatFull } from "../headline";
import { answerIds } from "./entries";
import { difference, movedOf, readOf } from "./moved";
import { daysBefore } from "./number-period";
import type { TileRendererProps } from "./props";
import type { Measured, MovedSaid } from "./table-cells";
import { beforeOf, type Course, coursesOf } from "./table-over";
import {
	crossesZero,
	dotReach,
	dotScale,
	isSummary,
	isTotal,
	measurable,
	rangeOf,
	scaleOf,
	shareOf,
	wholeAndPart,
} from "./table-scale";
import { valueText } from "./table-whole";

// What a table's widget asks of its value columns beyond their numbers (a bar, a shade, a dot,
// a part inside its whole, a small chart of its buckets), worked out once for an answer and the
// rows drawn: what each such column is measured against, and each drawn value as it is
// written, so a cell is formatted once and an undrawn one never.

type Asked = Pick<TileRendererProps, "answer" | "widget" | "messages"> & {
	locale: string | undefined;
	percentPlaces?: number | undefined;
	/** The places of the rows drawn, when they are not all of them: only those are written out. */
	drawn: readonly number[] | undefined;
	/** The columns written in whole units (`wholeColumns`). */
	whole: ReadonlySet<string>;
	/** The answer the table's is the whole of, when it is one (`tableAnswer`): its buckets are a row's small chart. */
	over?: TileAnswer | undefined;
	timeZone?: string | undefined;
};

/** What one column is drawn with beyond its numbers. */
type Draws = {
	bar: boolean;
	shaded: boolean;
	dot: boolean;
	/** The place of the column that is a part of this one, when it is the whole of `display.parts`. */
	part: number | undefined;
	/** Each row's values over the buckets, when the column draws them. */
	course: ((row: readonly ResultCell[]) => Course | undefined) | undefined;
	/** Each row's row in the period before, when the column writes how it moved. */
	before: ((row: readonly ResultCell[]) => readonly ResultCell[] | undefined) | undefined;
};

/** How one row's value moved from its row in the period before; none when it did not, or cannot be said. */
function movedAt(
	asked: Asked,
	now: { cells: readonly ResultCell[]; at: number; column: ResultColumn },
	before: readonly ResultCell[] | undefined,
): MovedSaid | undefined {
	const { column } = now;
	const [is, was] = [now.cells[now.at], before?.[now.at]].map((cell) => readOf(cell, column));
	if (was === undefined || was === null) return undefined;
	const delta = difference(is, was, column);
	const moved = delta && movedOf(delta, was, { column, props: asked, now: is ?? null });
	if (moved === undefined) return undefined;
	const { went, ...rest } = moved;
	const from = {
		was: writerOf(asked, column, true)(was),
		days: daysBefore(asked.over ?? asked.answer),
	};
	// The exact change is said only where the size is not it already.
	const exact = moved.size === moved.said.slice(1) ? undefined : moved.said;
	const said = asked.messages.changeSaid({
		...rest,
		exact,
		...from,
		...(went === undefined ? {} : { better: went }),
	});
	return { ...moved, said: `${column.label} ${said}` };
}

/** How each row drawn moved, by its place, and the room the longest takes. */
function movedOfRows(
	asked: Asked,
	at: number,
	column: ResultColumn,
	before: NonNullable<Draws["before"]>,
): Measured["moved"] {
	const places = asked.drawn ?? asked.answer.rows.map((_, place) => place);
	const rows = byPlace(asked, places, (cells) =>
		movedAt(asked, { cells, at, column }, before(cells)),
	);
	// The arrow and the space after it, then the size.
	const chars = Math.max(0, ...[...rows.values()].map((moved) => moved.size.length + 2));
	return { rows, chars };
}

/** By the place of each row given: what `of` makes of the row, where it makes anything. */
function byPlace<T>(
	asked: Asked,
	places: readonly number[],
	of: (cells: readonly ResultCell[]) => T | undefined,
): ReadonlyMap<number, T> {
	return new Map(
		places.flatMap((place): [number, T][] => {
			const made = of(asked.answer.rows[place] ?? []);
			return made === undefined ? [] : [[place, made]];
		}),
	);
}

/**
 * How a column's values are written: as a table writes any cell, but a rate whose change is
 * written beside it keeps the tenth of a point a headline's has (25.2%), since a change of
 * half a point beside "25%" reads as a number that did not move.
 */
function writerOf(asked: Asked, column: ResultColumn, moved: boolean) {
	const how = { whole: asked.whole, format: asked };
	return moved && column.format === "percent"
		? (cell: ResultCell) => formatFull(cell, column, asked)
		: (cell: ResultCell) => valueText(cell, column, how);
}

/** What `of` makes of a row that is no total: a total is drawn with no part of its own and no chart. */
const unlessTotal =
	<T>(of: (cells: readonly ResultCell[]) => T | undefined) =>
	(cells: readonly ResultCell[]) =>
		isTotal(cells) ? undefined : of(cells);

/** What a column draws beside its numbers and its bar: its dot's tick, the part in each bar, each row's small chart and how each moved. */
function beyond(
	asked: Asked,
	places: readonly number[],
	column: { at: number; is: ResultColumn },
	draws: Draws,
): Pick<Measured, "dot" | "parts" | "courses" | "moved"> {
	const { at } = column;
	const { part, course, before } = draws;
	const share = (cells: readonly ResultCell[]) =>
		part === undefined ? undefined : shareOf(cells[at] ?? null, cells[part] ?? null);
	return {
		...(part === undefined ? {} : { parts: byPlace(asked, places, unlessTotal(share)) }),
		...(course === undefined ? {} : { courses: byPlace(asked, places, unlessTotal(course)) }),
		...(before === undefined ? {} : { moved: movedOfRows(asked, at, column.is, before) }),
	};
}

/**
 * What of a column runs either way from zero, when its values fall on both sides of it
 * (`crossesZero`). Only a plain bar and a shade do: a dot stands on its own scale, and a whole
 * and its part are never below zero.
 */
function centredOf(rows: Asked["answer"]["rows"], at: number, draws: Draws): Measured["centred"] {
	const bar = draws.bar && !draws.dot && draws.part === undefined;
	if (!(bar || draws.shaded) || !crossesZero(rows, at)) return undefined;
	return { bar, heat: draws.shaded };
}

/** The benchmark uses the total row's own text and the same scale as its dots. */
function dotOf(
	rows: Asked["answer"]["rows"],
	at: number,
	bounds: ReturnType<typeof dotScale>,
	write: (cell: ResultCell) => string,
) {
	const total = rows.find((row) => isTotal(row))?.[at] ?? null;
	const against = dotReach(total, bounds);
	return { bounds, against, tick: against === undefined ? undefined : write(total) };
}

function columnScale(
	rows: Asked["answer"]["rows"],
	{ at, column }: { at: number; column: ResultColumn },
	dot: Measured["dot"],
	centred: Measured["centred"],
) {
	return dot
		? Math.max(-dot.bounds.least, dot.bounds.most)
		: scaleOf(rows, at, column, centred?.bar === true);
}

/** The scale and written values of a column whose cells carry marks. */
function measure(asked: Asked, at: number, column: ResultColumn, draws: Draws): Measured {
	const { rows } = asked.answer;
	const places = asked.drawn ?? rows.map((_, place) => place);
	const write = writerOf(asked, column, draws.before !== undefined);
	const texts = new Map(places.map((place) => [place, write(rows[place]?.[at] ?? null)]));
	const barred = draws.bar || draws.dot || draws.part !== undefined;
	const centred = centredOf(rows, at, draws);
	const dot = draws.dot ? dotOf(rows, at, dotScale(rows, at), write) : undefined;
	const scale = columnScale(rows, { at, column }, dot, centred);
	return {
		scale,
		chars: Math.max(0, ...[...texts.values()].map((text) => text.length)),
		texts,
		// A bar says how a value stands beside the others: with nothing to measure against, none is drawn.
		bar: barred && measurable(scale),
		heat: draws.shaded ? rangeOf(rows, at) : undefined,
		...(centred === undefined ? {} : { centred }),
		dot,
		...beyond(asked, places, { at, is: column }, draws),
	};
}

const NO_MEASURES: ReadonlyMap<string, Measured> = new Map();

/** The ids of the answer's columns a display option names, as the widget's query or the answer names them. */
function named(
	widget: Asked["widget"],
	entries: readonly string[] | undefined,
): ReadonlySet<string> {
	const answerId = answerIds(widget);
	return new Set((entries ?? []).map((entry) => answerId(entry)));
}

/**
 * The whole and the part `display.parts` names, as places in the answer's columns: none unless
 * it names two value columns of which one is a part of the other on every row.
 */
export function partsOf(
	asked: Pick<Asked, "answer" | "widget">,
): { whole: number; part: number } | undefined {
	const entries = named(asked.widget, displayOf("table", asked.widget.display).parts);
	const [a, b, ...more] = asked.answer.columns.flatMap((column, at) =>
		isValue(column) && entries.has(column.id) ? [at] : [],
	);
	if (a === undefined || b === undefined || more.length > 0) return undefined;
	return wholeAndPart(asked.answer.rows, a, b);
}

/** What a widget asks its table's columns be drawn with: the ids of the columns each option names. */
function wantedOf(asked: Asked) {
	const display = displayOf("table", asked.widget.display);
	return {
		bars: named(asked.widget, display.bars),
		heat: named(asked.widget, display.heat),
		dots: named(asked.widget, display.dots),
		trend: named(asked.widget, display.trend),
		change: named(asked.widget, display.change),
		parts: partsOf(asked),
		// The rows of the period before are found once for the table, whichever columns read them.
		before: (display.change?.length ?? 0) === 0 ? undefined : beforeOf(asked.over ?? asked.answer),
	};
}

/** What one column is drawn with, of what the widget asks. */
function drawsOf(asked: Asked, wanted: ReturnType<typeof wantedOf>, at: number): Draws {
	const id = asked.answer.columns[at]?.id ?? "";
	const { over } = asked;
	return {
		bar: wanted.bars.has(id),
		shaded: wanted.heat.has(id),
		dot: wanted.dots.has(id),
		part: wanted.parts?.whole === at ? wanted.parts.part : undefined,
		// A small chart draws the buckets beside the whole: a table with no whole has none.
		course: over !== undefined && wanted.trend.has(id) ? coursesOf(over, id) : undefined,
		before: wanted.change.has(id) ? wanted.before : undefined,
	};
}

const drawsAny = (draws: Draws) =>
	draws.bar ||
	draws.shaded ||
	draws.dot ||
	[draws.part, draws.course, draws.before].some((drawn) => drawn !== undefined);

/**
 * The value columns a widget draws beyond their numbers, by column id. `display.bars`, `heat`,
 * `dots`, `parts` and `trend` name entries as the widget's query does, or as the answer does.
 */
export function measuredOf(asked: Asked): ReadonlyMap<string, Measured> {
	const wanted = wantedOf(asked);
	const measured = asked.answer.columns.flatMap((column, at): [string, Measured][] => {
		if (!isValue(column)) return [];
		const draws = drawsOf(asked, wanted, at);
		return drawsAny(draws) ? [[column.id, measure(asked, at, column, draws)]] : [];
	});
	return measured.length === 0 ? NO_MEASURES : new Map(measured);
}

/**
 * The rows of a table drawn at first, and the rows each press of its button draws more of: more
 * than a tile that scrolls shows, few enough that a tile of a thousand rows opens at once.
 */
export const ROWS_DRAWN = 100;

/**
 * The rows drawn at first by a table or a list that is as tall as what it holds (`fit`): enough
 * to rank by, few enough that its tile stays about a screen's worth. Its button draws the rest.
 */
export const ROWS_FITTED = 12;

type Rows = readonly (readonly ResultCell[])[];

/**
 * Whether a row that folds dimensions (Other, a total) is of the rows drawn: the groups it
 * does not fold (its month, its outer group) are those of some row drawn. One that folds every
 * dimension, the grand total, is of them all. Only a group names a row: what a measure or a
 * calculation comes to in a fold is a value of its own, never a row's.
 */
function foldsDrawn(fold: readonly ResultCell[], drawn: Rows, columns: readonly ResultColumn[]) {
	const kept = columns.flatMap((column, at) =>
		roleOf(column) === "dimension" && !isMark(fold[at] ?? null) ? [at] : [],
	);
	return drawn.some((row) => kept.every((at) => same(row[at], fold[at])));
}

/** Whether two cells hold one value: exact values are told by their text. */
const same = (a: ResultCell | undefined, b: ResultCell | undefined) =>
	a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * The rows drawn, of the rows in a viewer's order: all of a table of `limit` rows or fewer,
 * Other and totals not counted, else its first `limit` rows with the rows that fold their
 * dimensions (Other, a total) where they were, under them or between them. A table by month and
 * plan has an Other and a total a month: only those of the months drawn are kept, so no total
 * stands under rows that are not there.
 */
export function drawnOf(
	order: readonly number[],
	rows: Rows,
	limit: number,
	columns: readonly ResultColumn[],
): readonly number[] {
	const plain = order.filter((place) => !isSummary(rows[place] ?? []));
	if (plain.length <= limit) return order;
	const first = new Set(plain.slice(0, limit));
	const drawn = [...first].map((place) => rows[place] ?? []);
	return order.filter((place) =>
		isSummary(rows[place] ?? []) ? foldsDrawn(rows[place] ?? [], drawn, columns) : first.has(place),
	);
}
