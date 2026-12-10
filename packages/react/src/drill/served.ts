// A click on a tile answered in the browser (`local`). The server has not sealed that answer,
// so the click cannot open a drill yet: the tile's marks are drawn with a seal of its own
// (`localDrill`), the server is asked for the tile, and the click opens on the server's sealed
// answer (`resealed`) at the group that was clicked, wherever the server's answer has it.

import {
	type AnswerDrill,
	canonical,
	type DrillOrigin,
	type DrillState,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import type { OpenedMark } from "./props";
import { drillFrom, type RowPlace } from "./state";

/** A click on a tile answered here: the drill it asked for, the mark it came from, and the answer clicked. */
export type Click = { state: DrillState; from: OpenedMark | undefined; answer: TileAnswer };

/** Where a click landed: a row of the answer or one sealed beside it, or a split line's group. */
type Place = RowPlace | { series: number };

const ROWS = "local";

/** Whether an answer's drill is one drawn for a local answer (`localDrill`): a click asks the server first. */
export const isLocalDrill = (drill: AnswerDrill | undefined) => drill?.execution === ROWS;
const WHOLE = "local-whole";
const SERIES = "local-series";

type Rows = readonly (readonly ResultCell[])[];

/** The first row of each group of a split line, as the server seals them (`AnswerDrill.series`). */
function firstOfEach(answer: TileAnswer): number[] {
	const fields = dimensionsOf(answer.columns);
	if (fields.length === 0 || answer.time === undefined) return [];
	const seen = new Set<string>();
	return answer.rows.flatMap((row, i) => {
		const key = keyOf(row, fields);
		if (seen.has(key)) return [];
		seen.add(key);
		return [i];
	});
}

/**
 * A drill to draw a local answer's marks with, each of its parts as the answer has them. Its
 * seals say only where a click landed (`placeOf`): no server opens them.
 */
export function localDrill(answer: TileAnswer): AnswerDrill {
	const first = firstOfEach(answer);
	return {
		execution: ROWS,
		answer: ROWS,
		...(answer.compare === undefined ? {} : { previous: { answer: ROWS } }),
		...(answer.whole === undefined ? {} : { whole: { answer: WHOLE } }),
		...(answer.compare?.whole === undefined ? {} : { previousWhole: { answer: WHOLE } }),
		...(first.length === 0 ? {} : { series: { answer: SERIES, first } }),
	};
}

/** Where a selection made on a local drill landed: the reverse of how `drillFrom` writes it. */
function placeOf(selection: string): Place | undefined {
	const read = /^(local|local-whole|local-series)#(p?)(\d+)$/u.exec(selection);
	if (read === null) return undefined;
	const [, seal, previous, digits] = read;
	const row = Number(digits);
	if (seal === SERIES) return { series: row };
	if (seal === WHOLE) return previous === "p" ? { previousWhole: row } : { whole: row };
	return previous === "p" ? { previous: row } : row;
}

const dimensionsOf = (columns: readonly ResultColumn[]) =>
	columns.flatMap((c, i) => (roleOf(c) === "dimension" ? [i] : []));

/** Whether a column is a line of the answer (a measure, a calc), not one of its groups. */
const isLine = (c: ResultColumn) => roleOf(c) === "measure" || roleOf(c) === "calc";

/** A row's groups: every column that is not a line of the answer (its bucket, its dimensions). */
const groupsOf = (columns: readonly ResultColumn[]) =>
	columns.flatMap((c, i) => (isLine(c) ? [] : [i]));

const keyOf = (row: readonly ResultCell[], at: readonly number[]) =>
	canonical(at.map((i) => row[i] ?? null));

/**
 * The rows a place is among, and the columns that name each row's group. A split line's groups
 * are the rows `first` lists: the local answer's own, or those the server sealed.
 */
function listOf(
	answer: TileAnswer,
	place: Place,
	first: readonly number[],
): { rows: Rows; at: readonly number[] } | undefined {
	const own = groupsOf(answer.columns);
	if (typeof place === "number") return { rows: answer.rows, at: own };
	if ("previous" in place) return answer.compare && { rows: answer.compare.rows, at: own };
	if ("series" in place) {
		// A row the list names that the answer lacks keeps its place, and matches no group.
		const rows = first.map((i) => answer.rows[i] ?? []);
		return { rows, at: dimensionsOf(answer.columns) };
	}
	// A whole's rows are in the answer's columns without its time column.
	const columns = answer.columns.filter((c) => roleOf(c) !== "time");
	const rows = "whole" in place ? answer.whole?.rows : answer.compare?.whole?.rows;
	return rows && { rows, at: groupsOf(columns) };
}

const indexOf = (place: Place): number =>
	typeof place === "number" ? place : (Object.values(place)[0] ?? -1);

/** The same kind of place at another row. */
function placedAt(place: Place, row: number): Place {
	if (typeof place === "number") return row;
	if ("previous" in place) return { previous: row };
	if ("whole" in place) return { whole: row };
	return "series" in place ? { series: row } : { previousWhole: row };
}

/**
 * The place in the server's answer of the group clicked in the local one: the row of the same
 * groups, wherever the server ranked it. None where the server's answer has no such group (its
 * rows moved on since the slices were read): the click then opens nothing.
 */
function sameGroup(local: TileAnswer, server: TileAnswer, place: Place): Place | undefined {
	const clicked = listOf(local, place, firstOfEach(local));
	const row = clicked?.rows[indexOf(place)];
	const theirs = listOf(server, place, server.drill?.series?.first ?? []);
	if (clicked === undefined || row === undefined || theirs === undefined) return undefined;
	const key = keyOf(row, clicked.at);
	const found = theirs.rows.findIndex((cells) => keyOf(cells, theirs.at) === key);
	return found === -1 ? undefined : placedAt(place, found);
}

type Opened = { state: DrillState; from: OpenedMark | undefined };

/** The line and view a click asked for, which its drill on the server's answer keeps. */
const lineAndView = ({ state }: Click) => ({
	view: state.view,
	...(state.entry === undefined ? {} : { entry: state.entry }),
});

/** A drill on the server's answer at a place of it: a split line's group, or a row. */
function openedAt(
	click: Click,
	origin: DrillOrigin,
	drill: AnswerDrill,
	place: Place,
): Opened | undefined {
	const at = lineAndView(click);
	if (typeof place === "object" && "series" in place) {
		const sealed = drill.series && { ...drill.series, execution: drill.execution };
		const state = drillFrom(origin, sealed, { ...at, row: place.series });
		return state && { state, from: undefined };
	}
	const state = drillFrom(origin, drill, { ...at, row: place });
	return state && { state, from: click.from && { ...click.from, row: place } };
}

/**
 * The whole tile as a click asked for it, on the server's answer: its line and view, but the
 * server's first view where the click asked for the line's records and the server lists none
 * (`withoutItems`, which a local answer does not know).
 */
function wholeTile(click: Click, server: TileAnswer, drill: AnswerDrill) {
	const { entry, view } = lineAndView(click);
	// A tile of one line names none: the line is the answer's only one.
	const line = entry ?? server.columns.find((c) => isLine(c))?.id;
	const unlisted = line !== undefined && drill.withoutItems?.includes(line) === true;
	return {
		...(entry === undefined ? {} : { entry }),
		...(view.by === "items" && unlisted ? {} : { view }),
	};
}

/**
 * A click on a local answer, as a drill on the server's sealed answer of the same tile: the
 * same line and view, at the row of the group clicked (the whole tile where no row was).
 * Undefined where the server's answer does not drill, or no longer has that group.
 */
export function resealed(
	click: Click,
	origin: DrillOrigin,
	server: TileAnswer,
): Opened | undefined {
	const { drill } = server;
	const [selection] = click.state.path;
	if (drill === undefined) return undefined;
	if (selection === undefined) {
		const state = drillFrom(origin, drill, wholeTile(click, server, drill));
		return state && { state, from: undefined };
	}
	const local = placeOf(selection);
	const place = local === undefined ? undefined : sameGroup(click.answer, server, local);
	return place === undefined ? undefined : openedAt(click, origin, drill, place);
}
