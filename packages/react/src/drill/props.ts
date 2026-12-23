import {
	type AnswerDrill,
	type DrillOrigin,
	type DrillState,
	type DrillView,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
	wholeAnswer,
} from "@derive-to/dashboards-core";
import type { KeyboardEvent, MouseEvent } from "react";
import { groupName } from "../bucket-name";
import type { SeriesOrigin } from "../comparison";
import { formatCell, isTotal } from "../format";
import type { CellFormat, Messages } from "../messages";
import { splitKey } from "../series";
import { drillFrom, type RowPlace } from "./state";

/**
 * What a drillable mark spreads on its element: a button a click or Enter opens. It is one of
 * its tile's marks, which are one tab stop together (`roving.tsx`): the tile makes one of them
 * reachable by Tab and moves between them with the arrow keys.
 */
export type DrillMarkProps = {
	role: "button";
	tabIndex: -1;
	"aria-label": string;
	/** A note the mark is read with: on a tile not updated for these filters, the note that says so. */
	"aria-describedby"?: string;
	"data-drill": "";
	"data-roving": "";
	onClick: (event: MouseEvent) => void;
	onKeyDown: (event: KeyboardEvent) => void;
};

/**
 * What a renderer drills its answer with; absent where drilling is off. `props(row, entry)`
 * gives the props a mark spreads, or undefined for a row that does not drill (a row the server
 * sealed no selection for). `open(row, entry)` opens it from a chart kit's own
 * event. A row is its index in `answer.rows` or the row itself; `entry` is the line clicked
 * (`m1`), needed when the answer has more than one.
 */
export type TileDrill = {
	/** `written` is how the tile writes the entry's value, when not as `formatCell` does: the mark is named by what is seen. */
	props: (
		row: number | readonly ResultCell[],
		entry?: string,
		written?: string,
	) => DrillMarkProps | undefined;
	/**
	 * A group comparison: every measure of a row's group, regrouped by the view's fields, if the
	 * server sealed the row. Not the period before, which a row of `answer.compare` opens.
	 */
	compareGroups?: (
		row: Row,
		view: Extract<DrillView, { by: "comparison" }>,
	) => (() => void) | undefined;
	open: (row: number | readonly ResultCell[] | undefined, entry?: string) => void;
	/**
	 * Whether a row's mark is the one the open drill started from, so a renderer can keep it lit
	 * while what is behind it is read. A link opened from elsewhere started from no mark here.
	 */
	isOpen?: (row: number | readonly ResultCell[], entry?: string) => boolean;
	/**
	 * Says the order the tile reads its marks in, where that is not the answer's own (bars
	 * ranked by value): each mark by its row and its line, first to last. The dashboard's drill
	 * steps from a mark to the one beside it in this order. A renderer that draws rows in the
	 * answer's order need not call it.
	 */
	order?: (
		marks: readonly { row: number | readonly ResultCell[]; entry?: string | undefined }[],
	) => void;
	/** The whole tile, as its Rows button opens it: on Items unless another view is named. */
	openAll: (entry?: string, view?: DrillView) => void;
	/** The whole tile's records, as a drill state to draw in place (a list of records). */
	items: () => DrillState | undefined;
	/** Open a time series over the full period by its splitKey. */
	openSeries?: (key: string, entry: string) => void;
};

type Rows = readonly (readonly ResultCell[])[];

/** The mark a drill opened from: its row's place in the tile's answer, and its line when the tile has several. */
export type OpenedMark = { row: RowPlace; entry?: string | undefined };

type Answer = {
	columns: readonly ResultColumn[];
	rows: Rows;
	time?: TileAnswer["time"];
	/** With `time.whole`: the whole range's rows, whose rows a number tile's figures are. */
	whole?: { rows: Rows };
	compare?: { rows: Rows; whole?: { rows: Rows } };
	drill?: AnswerDrill;
	/** Where each line of an answer that joins several queries came from (`comparison.ts`). */
	seriesOrigins?: ReadonlyMap<string, SeriesOrigin>;
};

/** Whether a column is a line of the answer (a measure, a calc), not one of its groups. */
export const isLine = (c: ResultColumn) => roleOf(c) === "measure" || roleOf(c) === "calc";

/** The line a mark is of, and how its tile writes that line's value when not as `formatCell` does. */
type Marked = { entry?: string | undefined; written?: string | undefined };

/** A mark's name for a screen reader: its groups, then its value, as the tile writes it. */
function markLabel(
	answer: Answer,
	row: readonly ResultCell[],
	format: CellFormat & { messages: Messages },
	{ entry, written }: Marked = {},
) {
	// A named line: the row's groups, then that line by its label ("Ada, Hours 12.5"), so two
	// cells of one row are told apart. Otherwise every column, as the row reads.
	const named = answer.columns.length > 1 ? entry : undefined;
	// A total folds every group it spans into one, so it reads "Total" once, not once for each.
	const text = answer.columns
		.map((c, i) => ({ c, cell: row[i] ?? null, folded: isTotal(row[i]) && isTotal(row[i - 1]) }))
		.filter(({ c, folded }) => (isLine(c) ? named === undefined || c.id === named : !folded))
		.map(({ c, cell }) => {
			if (!isLine(c)) return groupName(answer, { cell, column: c }, format);
			const value = c.id === entry && written !== undefined ? written : formatCell(cell, c, format);
			return named !== undefined && isLine(c) ? `${c.label} ${value}` : value;
		})
		.join(", ");
	return format.messages.drillMark(text);
}

/** Match the series by its raw dimensions, on the whole answer or the sealed group list. */
function seriesState(answer: Answer, origin: DrillOrigin, key: string, entry: string) {
	const drill = answer.drill;
	if (!drill) return;
	const whole = wholeAnswer(answer);
	const sealed = whole ? drill.whole : drill.series;
	if (!sealed) return;
	const fields = (whole ?? answer).columns.flatMap((c, i) =>
		roleOf(c) === "dimension" ? [i] : [],
	);
	const rows = whole?.rows ?? drill.series?.first.map((i) => answer.rows[i]) ?? [];
	const row = rows.findIndex(
		(cells) => cells !== undefined && splitKey(fields.map((i) => cells[i] ?? null)) === key,
	);
	return drillFrom(
		origin,
		{ ...sealed, execution: drill.execution },
		{ row, entry, view: { by: "trend" } },
	);
}

/** Find a renderer’s original row by identity, indexing each answer only when a renderer passes a row. */
const positions = new WeakMap<Answer["rows"], Map<readonly ResultCell[], number>>();

function position(rows: Answer["rows"], row: readonly ResultCell[]): number | undefined {
	let index = positions.get(rows);
	if (!index) {
		index = new Map();
		// Keep the first occurrence, as indexOf does when a caller reuses the same array.
		for (const [place, cells] of rows.entries()) {
			if (!index.has(cells)) index.set(cells, place);
		}
		positions.set(rows, index);
	}
	return index.get(row);
}

/** A row found by identity among the rows sealed beside the answer's: the period before's, the whole's, or the period before's whole. */
function besidePlace(answer: Answer, row: readonly ResultCell[]): RowPlace | undefined {
	const previous = answer.compare && position(answer.compare.rows, row);
	if (previous !== undefined) return { previous };
	const whole = answer.whole && position(answer.whole.rows, row);
	if (whole !== undefined) return { whole };
	const before = answer.compare?.whole && position(answer.compare.whole.rows, row);
	return before === undefined ? undefined : { previousWhole: before };
}

function at(answer: Answer, row: Row): RowPlace {
	if (typeof row === "number") return Number.isInteger(row) && row < answer.rows.length ? row : -1;
	return position(answer.rows, row) ?? besidePlace(answer, row) ?? -1;
}

/**
 * The answer a row is named by: a whole row's cells are in the whole's columns, which have no
 * time column, so it is named by those; any other row by the answer's own.
 */
function namedBy(answer: Answer, row: Row): Answer {
	const place = at(answer, row);
	const whole = typeof place === "object" && !("previous" in place);
	const columns = whole ? wholeAnswer(answer)?.columns : undefined;
	return columns === undefined ? answer : { ...answer, columns };
}

const warnedAboutCopy = new WeakSet<Answer>();

/** Copies can match more than one period or selection. Tell custom renderers how to identify the row. */
function comparisonRow(answer: Answer, row: Row) {
	const place = at(answer, row);
	if (place === -1 && typeof row !== "number" && !warnedAboutCopy.has(answer)) {
		warnedAboutCopy.add(answer);
		// oxlint-disable-next-line no-console -- an invalid renderer argument has no on-screen error surface.
		console.warn(
			"drill.compareGroups needs an original answer row or its index in answer.rows. Keep the index when copying or sorting rows.",
		);
	}
	return place;
}

/** What one line of an answer drills: the answer it came from, its id there, and where a row is in it. */
type Source = {
	answer: Answer;
	origin: DrillOrigin;
	entry: string | undefined;
	placeOf: (row: Row) => RowPlace | undefined;
};

/** The origin of another of a widget's queries; a free query is its own whole origin. */
const ofQuery = (origin: DrillOrigin, query: string | undefined): DrillOrigin =>
	query === undefined || origin.kind === "query" ? origin : { ...origin, query };

/**
 * A renderer's drill for one answer: each row's sealed selection, opened as a drill state the
 * host receives. Undefined when the answer carries nothing to drill with.
 */
export function tileDrill(a: {
	answer: Answer;
	origin: DrillOrigin;
	format: CellFormat & { messages: Messages };
	/** The drill a mark opens, and the mark it opened from (none for the whole tile). */
	onDrill: (state: DrillState, from?: OpenedMark) => void;
	/** The mark the drill now open started from, when it was one of this tile's. */
	opened?: OpenedMark | undefined;
	/** The order the tile's renderer reads its marks in, when it says. */
	onOrder?: ((marks: readonly OpenedMark[]) => void) | undefined;
}): TileDrill | undefined {
	const { answer } = a;
	if (answer.drill === undefined) return undefined;
	const lines = new Set(answer.columns.filter(isLine).map((c) => c.id));
	const single = lines.size <= 1;
	// A mark of an answer with more than one line must name its line: never guess the first.
	// And what it names must be a line. A drill is of a value: a group's id sent as its line is
	// refused by the server, so a renderer that names one gets no mark, not a mark that fails.
	const unsaid = (entry: string | undefined, view: DrillView | undefined) =>
		entry === undefined ? !single && view?.by !== "comparison" : !lines.has(entry);
	// A line of a joined answer drills the answer it came from, by its own id and row there.
	const sourceOf = (entry: string | undefined): Source => {
		const from = entry === undefined ? undefined : answer.seriesOrigins?.get(entry);
		if (from === undefined)
			return { answer, origin: a.origin, entry, placeOf: (row) => at(answer, row) };
		return {
			answer: from.answer,
			origin: ofQuery(a.origin, from.query),
			entry: from.entry,
			placeOf: (row) => {
				const cells = typeof row === "number" ? answer.rows[row] : row;
				return cells === undefined ? undefined : from.positions.get(cells);
			},
		};
	};
	const stateOf = (row: Row | undefined, entry?: string, view?: DrillView) => {
		if (unsaid(entry, view)) return;
		const source = sourceOf(entry);
		const place = row === undefined ? undefined : source.placeOf(row);
		// The query this line is of has no row for this group: nothing stands behind it.
		if (row !== undefined && place === undefined) return;
		return drillFrom(source.origin, source.answer.drill, {
			...(place === undefined ? {} : { row: place }),
			...(source.entry === undefined ? {} : { entry: source.entry }),
			...(view === undefined ? {} : { view }),
		});
	};
	const open = (row: Row | undefined, entry?: string, view?: DrillView) => {
		const state = stateOf(row, entry, view);
		if (state === undefined) return;
		a.onDrill(state, row === undefined ? undefined : { row: at(answer, row), entry });
	};
	const { opened } = a;
	const firstLine = answer.columns.find(isLine)?.id;
	return {
		open: (row, entry) => {
			open(row, entry);
		},
		isOpen: (row, entry) =>
			opened !== undefined &&
			samePlace(opened.row, at(answer, row)) &&
			(opened.entry === undefined || entry === undefined || opened.entry === entry),
		order: (marks) => {
			a.onOrder?.(marks.map((mark) => ({ row: at(answer, mark.row), entry: mark.entry })));
		},
		compareGroups: (row, view) => {
			// A joined row is a group of several queries: no one of them sealed it whole.
			if (answer.seriesOrigins !== undefined) return;
			const state = drillFrom(a.origin, answer.drill, { row: comparisonRow(answer, row), view });
			return state === undefined
				? undefined
				: () => {
						a.onDrill(state);
					};
		},
		openSeries: (key, entry) => {
			const source = sourceOf(entry);
			const state = seriesState(source.answer, source.origin, key, source.entry ?? entry);
			if (state !== undefined) a.onDrill(state);
		},
		items: () => stateOf(undefined, single ? undefined : firstLine, ITEMS),
		openAll: (entry, view) => {
			const line = entry ?? firstLine;
			const unavailable = line !== undefined && answer.drill?.withoutItems?.includes(line) === true;
			open(
				undefined,
				entry ?? (single ? undefined : firstLine),
				view ?? (unavailable ? undefined : ITEMS),
			);
		},
		props: (row, entry, written) => {
			const cells = typeof row === "number" ? answer.rows[row] : row;
			if (cells === undefined || stateOf(row, entry) === undefined) return;
			return markProps(markLabel(namedBy(answer, row), cells, a.format, { entry, written }), () => {
				open(row, entry);
			});
		},
	};
}

/**
 * The same drill, each mark it makes read with the element `id` names: the note of a tile not
 * updated for these filters, so a screen reader moving from mark to mark hears that the value
 * is from before, as a sighted reader sees the note above it.
 */
export function describedBy(drill: TileDrill, id: string): TileDrill {
	return {
		...drill,
		props: (row, entry, written) => {
			const marks = drill.props(row, entry, written);
			return marks === undefined ? undefined : { ...marks, "aria-describedby": id };
		},
	};
}

type Row = number | readonly ResultCell[];
const ITEMS: DrillView = { by: "items" };

/** Whether two places are one: the same row of the same rows. */
export const samePlace = (a: RowPlace, b: RowPlace) => JSON.stringify(a) === JSON.stringify(b);

/** A mark's props: a button by role, named, that opens on a click, Enter or Space. */
const markProps = (label: string, open: () => void): DrillMarkProps => ({
	role: "button",
	tabIndex: -1,
	"aria-label": label,
	"data-drill": "",
	"data-roving": "",
	onClick: open,
	onKeyDown: (event) => {
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		open();
	},
});
