import {
	addsUp,
	isMark,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import type { CSSProperties, ReactNode } from "react";
import { groupName } from "../bucket-name";
import { betterMark, type Went, wentFor } from "../change-text";
import { isNumeric, isValue } from "../columns";
import type { DrillMarkProps } from "../drill/props";
import { compareGroupLabel } from "../drill/words";
import { formatCell, plotValue } from "../format";
import type { CellFormat, Messages } from "../messages";
import { ValueIcon } from "../value-icon";
import type { Moved } from "./moved";
import { sized } from "./table-columns";
import type { Course } from "./table-over";
import { depthOf, dotReach, reachOf, sideDepthOf } from "./table-scale";
import { Trend } from "./table-trend";
import { valueText } from "./table-whole";

// One cell of a table, by what it holds: words cut to one line, a number set to the right, yes
// or no as a quiet badge, a value with a bar as long as it stands beside its column's largest,
// or a cell shaded by its value. What a cell says is always the answer's own cell as its
// column writes it; the bar and the shade are drawn beside that.

// A drill mark goes on a button inside its cell, never on the cell or the row: a role given to
// a cell or a row replaces its own, and the table would lose its rows and headers.

/** A mark as a cell's button carries it: a button has its role of itself. */
export type CellMark = Omit<DrillMarkProps, "role" | "onClick"> &
	Partial<Pick<DrillMarkProps, "onClick">>;

/** A row that opens whole: the row takes a click anywhere, the button in its heading cell the keyboard. */
export function rowMark(marks: DrillMarkProps | undefined) {
	if (marks === undefined) return { row: undefined, button: undefined };
	const { role: _role, onClick, ...button } = marks;
	return { row: { onClick, "data-drill": "" }, button };
}

/**
 * A cell's content, inside the button that opens it when the cell is a mark. A card's cell is
 * led by its column's name (`label`), and the button holds that too: one box then lays the
 * name, the value and its bar on a line, and the whole line opens the cell.
 */
function Marked(props: { mark: CellMark | undefined; label?: ReactNode; children: ReactNode }) {
	const { mark, label, children } = props;
	if (mark === undefined)
		return (
			<>
				{label}
				{children}
			</>
		);
	return (
		<button type="button" className="dd-cell-mark" {...mark}>
			{label}
			{children}
		</button>
	);
}

/** How a column of values is drawn beyond its numbers. */
export type Measured = {
	/** What its values are measured against (`scaleOf`). */
	scale: number;
	/** The most characters any of its values is written in: the room its numbers keep beside a bar. */
	chars: number;
	/** Each drawn value as written, by its row's place in the answer. */
	texts: ReadonlyMap<number, string>;
	bar: boolean;
	/** The least and the most of its values, when its cells are shaded by where they stand between them. */
	heat: { least: number; most: number } | undefined;
	/**
	 * Set when the column's values fall on both sides of zero (`crossesZero`): its plain bars run
	 * either way from a centre line, and its shade is two hues, each paler toward zero.
	 */
	centred?: { bar: boolean; heat: boolean } | undefined;
	/**
	 * Set when its bar is a dot on the scale (`display.dots`): where the total row stands on it,
	 * from 0 to 1, drawn as a tick; no tick for a table with no total.
	 */
	dot?:
		| {
				bounds: { least: number; most: number };
				against: number | undefined;
				tick: string | undefined;
		  }
		| undefined;
	/**
	 * Set when the column is the whole of `display.parts`: by a row's place in the answer, how
	 * much of its bar the part fills, from 0 to 1.
	 */
	parts?: ReadonlyMap<number, number> | undefined;
	/** Set when the column draws its buckets (`display.trend`): each row's values over them, by its place in the answer. */
	courses?: ReadonlyMap<number, Course> | undefined;
	/**
	 * Set when the column writes how its values moved against the period before
	 * (`display.change`): by a row's place in the answer, how it moved; none for a row that did
	 * not move or has no row before. `chars` is the room the longest takes.
	 */
	moved?: { rows: ReadonlyMap<number, MovedSaid>; chars: number } | undefined;
};

/** How a value moved, and the whole of it in words ("up 0.9 pts from 28.5% in the 13 weeks before"). */
export type MovedSaid = Moved & { said: string };

/** What every cell of a row is drawn with. */
export type CellAt = {
	heading: boolean;
	format: CellFormat & { messages: Messages };
	/** The columns drawn beyond their numbers, by column id. */
	measured: ReadonlyMap<string, Measured>;
	/** The value columns written in whole units, by column id (`wholeColumns`). */
	whole: ReadonlySet<string>;
	/** The widths set for columns, by column id (`display.columnSettings`). */
	widths: ReadonlyMap<string, number>;
	/** The row's place in the answer. */
	place: number;
	/** Whether the table is drawn as cards: each cell then says it is one, and is led by its column's name. */
	cards: boolean;
	/** Whether the row is a total: the sum of the rows above it takes no bar and no shade. */
	total: boolean;
	/** Whether the row is the rest, as Other: its bar is the grey of context. */
	other: boolean;
	/** The answer's time buckets, so a bucket still running is named so (`groupName`). */
	time: TileAnswer["time"];
};

type Vars = CSSProperties & Record<`--dd-${string}`, string>;

/** Whether a value is below zero. */
const below = (cell: ResultCell) => (plotValue(cell) ?? 0) < 0;

/** The tone of a value's bar: the rest in grey, a value below zero in the warning colour, else the first series' colour. */
function toneOf(cell: ResultCell, other: boolean) {
	if (other) return "other";
	return below(cell) ? "negative" : "series";
}

/** A length or a share as a CSS percent, to a tenth. */
const percent = (share: number) => `${String(Math.round(share * 1000) / 10)}%`;

/** How a bar is drawn: a dot on its scale, a whole with its part inside, or a plain length. */
const formOf = (at: Measured, part: number | undefined) => {
	if (at.dot !== undefined) return "dot";
	return part === undefined ? undefined : "parts";
};

/** What a bar in a column on both sides of zero says: that it runs from a centre line, and left when its value is below zero. */
function centredMarks(cell: ResultCell, at: Measured) {
	if (at.centred?.bar !== true) return {};
	return { "data-centred": "true", "data-below": below(cell) ? "true" : undefined };
}

/**
 * A value with its bar: the bar in a track every row shares the length of, then the number in
 * room every row shares. A column of dots draws a dot where the value stands and a tick where
 * the total does; the whole of two parts draws its part filled inside its own length. In a
 * column on both sides of zero, the bar runs from a centre line: right above zero, left below.
 */
function Bar({ text, cell, at }: { text: string; cell: ResultCell; at: Measured & CellAt }) {
	const part = at.parts?.get(at.place);
	const against = at.dot?.against;
	const vars: Vars = {
		"--dd-fill": percent(at.dot ? (dotReach(cell, at.dot.bounds) ?? 0) : reachOf(cell, at.scale)),
		"--dd-chars": String(at.chars),
		...(part === undefined ? {} : { "--dd-part": String(Math.round(part * 1000) / 1000) }),
		...(against === undefined ? {} : { "--dd-against": percent(against) }),
	};
	return (
		<span
			className="dd-table-bar"
			data-form={formOf(at, part)}
			data-against={against === undefined ? undefined : "true"}
			data-total={at.total ? "true" : undefined}
			{...centredMarks(cell, at)}
			data-tone={toneOf(cell, at.other)}
			style={vars}
		>
			<span className="dd-table-bar-track" />
			<span className="dd-table-bar-value">{text}</span>
		</span>
	);
}

/**
 * How deep a cell is shaded, as the style that says so, and whether it wears the hue of below
 * zero (in a column on both sides of zero alone); none for a column that is not shaded, or a
 * cell with no value.
 */
function shadeOf(
	cell: ResultCell,
	how: Measured | undefined,
): { style: Vars; below: boolean } | undefined {
	if (how?.heat === undefined) return undefined;
	const shade =
		how.centred?.heat === true
			? sideDepthOf(cell, how.heat)
			: { depth: depthOf(cell, how.heat), below: false };
	if (shade?.depth === undefined) return undefined;
	const style = { "--dd-heat": String(Math.round(shade.depth * 100) / 100) };
	return { style, below: shade.below };
}

/**
 * What a cell carries only where the table is cards. There a table's own layout is gone, and
 * with it, in some browsers, what a screen reader is told of it: so the cell says it is a cell,
 * and its column's name is written before it for the eye alone, the header still naming it
 * for a screen reader.
 */
const semantics = (at: CellAt) => {
	if (at.heading) return { scope: "row", role: at.cards ? "rowheader" : undefined } as const;
	return at.cards ? ({ role: "cell" } as const) : {};
};

/** The column's name before a card's cell. */
function Label({ column, at }: { column: ResultColumn; at: CellAt }) {
	if (!at.cards) return null;
	return (
		<span className="dd-table-label" aria-hidden="true">
			{column.label}
		</span>
	);
}

/**
 * What a cell is drawn with, of what its column is. A total, and a cell with no value, are
 * drawn plain: no bar, no shade, no chart. A total of a column of dots alone keeps its scale,
 * and stands on it as the tick the rows above are read against.
 */
function drawnWith(
	measured: Measured | undefined,
	cell: ResultCell,
	at: CellAt,
): Measured | undefined {
	if (cell === null) return undefined;
	return at.total && measured?.dot === undefined ? undefined : measured;
}

/**
 * A value cell's number: with its bar, or alone. An element of its own either way: the theme
 * underlines it under the pointer where its cell opens, and a card sets it opposite its name.
 */
function figureOf(text: string, cell: ResultCell, at: CellAt, how: Measured | undefined) {
	if (how?.bar === true) return <Bar text={text} cell={cell} at={{ ...how, ...at }} />;
	return <span className="dd-table-value">{text}</span>;
}

const ARROW = { up: "↑", down: "↓" } as const;

/**
 * How a value moved against the period before, after its number: an arrow and how far, in the
 * colour of better or worse where the column says which is which, and the whole of it in words
 * a pointer away and for a screen reader. A row that did not move keeps the room, so the
 * numbers before it stay in line.
 */
function MovedMark({ moved }: { moved: MovedSaid | undefined }) {
	if (moved === undefined) return <span className="dd-table-moved" />;
	return (
		<span
			className="dd-table-moved"
			data-way={moved.way}
			{...betterMark(moved.went)}
			title={moved.said}
		>
			<span aria-hidden="true">
				{ARROW[moved.way]} {moved.size}
			</span>
			<span className="dd-sr-only">{moved.said}</span>
		</span>
	);
}

/** What a value cell holds: its number and bar, after the small chart of its buckets when the column draws them, and before how it moved. */
function valueBody(props: { text: string; cell: ResultCell; column: ResultColumn; at: CellAt }) {
	const { text, cell, column, at } = props;
	const measured = at.measured.get(column.id);
	const how = drawnWith(measured, cell, at);
	const figure = figureOf(text, cell, at, how);
	const course = how?.courses?.get(at.place);
	const moved = measured?.moved;
	if (course === undefined && moved === undefined) return figure;
	const vars: Vars | undefined =
		moved === undefined ? undefined : { "--dd-moved-chars": String(moved.chars) };
	return (
		<span className="dd-table-figure" style={vars}>
			{course === undefined ? null : <Trend course={course} line={!addsUp(column)} />}
			{figure}
			{moved === undefined ? null : <MovedMark moved={moved.rows.get(at.place)} />}
		</span>
	);
}

/**
 * Whether a cell of a column of changes is for the better or the worse, by its own value's
 * sign, where the column says which way is better. None for no change, no value, or a column
 * that is no change: a level is never good or bad by itself.
 */
function wentOf(cell: ResultCell, column: ResultColumn): Went | undefined {
	if (column.signed !== true) return undefined;
	const sign = Math.sign(plotValue(cell) ?? 0);
	if (sign !== 1 && sign !== -1) return undefined;
	return wentFor(column, sign === 1 ? "up" : "down");
}

/** For a screen reader, after the value: the colour of a change is never the only thing that says it. */
function WentWord({ went, messages }: { went: Went | undefined; messages: Messages }) {
	if (went === undefined) return null;
	return (
		<span className="dd-sr-only">
			{went === "better" ? messages.changeBetter : messages.changeWorse}
		</span>
	);
}

/**
 * An amount written in whole units is in full a pointer away. It is written as the pointer moves over
 * the cell, never for every cell drawn, and again on each move, so it is the amount the cell holds now.
 */
function fullOn(text: string, props: { cell: ResultCell; column: ResultColumn; at: CellAt }) {
	const { cell, column, at } = props;
	if (!at.whole.has(column.id)) return;
	return ({ currentTarget }: { currentTarget: HTMLElement }) => {
		const full = formatCell(cell, column, at.format);
		if (full === text) currentTarget.removeAttribute("title");
		else currentTarget.title = full;
	};
}

/** The width set for a cell's column; none in a card, where a cell has a line to itself. */
const boxOf = (column: ResultColumn, at: CellAt) =>
	at.cards ? {} : sized(at.widths.get(column.id));

/** A cell of a column of values: its number, with its bar or its shade when the column draws one. */
function ValueCell(props: {
	cell: ResultCell;
	column: ResultColumn;
	at: CellAt;
	mark: CellMark | undefined;
}) {
	const { cell, column, at, mark } = props;
	const Tag = at.heading ? "th" : "td";
	const measured = at.measured.get(column.id);
	const how = drawnWith(measured, cell, at);
	// A column drawn beyond its numbers writes its total as it writes its rows.
	const text = measured?.texts.get(at.place) ?? valueText(cell, column, at);
	const shade = at.total ? undefined : shadeOf(cell, how);
	const went = wentOf(cell, column);
	const box = boxOf(column, at);
	return (
		<Tag
			data-numeric="true"
			{...betterMark(went)}
			onPointerMove={fullOn(text, props)}
			data-empty={cell === null ? "true" : undefined}
			data-heat={shade === undefined ? undefined : "true"}
			data-below={shade?.below === true ? "true" : undefined}
			{...box}
			style={{ ...box.style, ...shade?.style }}
			{...semantics(at)}
		>
			<Marked mark={mark} label={<Label column={column} at={at} />}>
				{valueBody({ text, cell, column, at })}
				<WentWord went={went} messages={at.format.messages} />
			</Marked>
		</Tag>
	);
}

/** A cell of words: yes or no as a badge, anything else on one line, cut where it has no room. */
function WordCell(props: {
	cell: ResultCell;
	column: ResultColumn;
	at: CellAt;
	mark: CellMark | undefined;
}) {
	const { cell, column, at, mark } = props;
	const Tag = at.heading ? "th" : "td";
	const box = boxOf(column, at);
	if (typeof cell === "boolean") {
		return (
			<Tag {...box} {...semantics(at)}>
				<Marked mark={mark} label={<Label column={column} at={at} />}>
					<span className="dd-badge" data-tone={cell ? "accent" : "neutral"}>
						{formatCell(cell, column, at.format)}
					</span>
				</Marked>
			</Tag>
		);
	}
	// A dimension with no value on a row is named as that ("No owner"), in the muted colour. In a
	// column of numbers the words keep the column's side, under the numbers and their heading.
	const text = groupName(at, { cell, column }, at.format);
	// Only the row's name needs the words in sight: in any other column they would repeat down it.
	const none = cell === null && !at.heading;
	return (
		<Tag
			data-empty={cell === null ? "true" : undefined}
			data-numeric={isNumeric(column) ? "true" : undefined}
			title={none ? text : undefined}
			{...box}
			{...semantics(at)}
		>
			<Marked mark={mark} label={<Label column={column} at={at} />}>
				{none ? <NoValue text={text} /> : <Words cell={cell} column={column} text={text} />}
			</Marked>
		</Tag>
	);
}

/** A cell's words, after the host's icon for a group's value (a platform's logo), if any. */
function Words(props: { cell: ResultCell; column: ResultColumn; text: string }) {
	const { cell, column } = props;
	return (
		<span className="dd-table-text">
			{typeof cell === "string" && roleOf(column) === "dimension" ? (
				<ValueIcon dimension={column.member ?? column.id} value={cell} />
			) : null}
			{props.text}
		</span>
	);
}

/** No value, in a column that is not the row's name: a dash for the eye, the words ("No coupon") for a screen reader. */
function NoValue({ text }: { text: string }) {
	return (
		<span className="dd-table-text">
			<span aria-hidden="true">–</span>
			<span className="dd-sr-only">{text}</span>
		</span>
	);
}

/** One cell: a mark that folds dimensions as the row's heading, a value, or words. */
export function Cell(props: {
	cell: ResultCell;
	column: ResultColumn | undefined;
	span: number;
	compare?: { open: () => void; label: string } | undefined;
	at: CellAt;
	/** What opens from this cell: its own line, or the whole row's from its heading cell. */
	mark: CellMark | undefined;
}) {
	const { cell, column, at, mark } = props;
	if (isMark(cell) || column === undefined)
		return (
			<th scope="row" colSpan={props.span} role={at.cards ? "rowheader" : undefined}>
				<Marked mark={mark}>{formatCell(cell, column, at.format)}</Marked>
			</th>
		);
	if (props.compare) {
		const text = formatCell(cell, column, at.format);
		const name = (at.format.messages.drillCompareGroup ?? compareGroupLabel)(props.compare.label);
		return (
			<th scope="row" role={at.cards ? "rowheader" : undefined}>
				<Label column={column} at={at} />
				<button
					type="button"
					className="dd-compare-label"
					aria-label={name}
					title={name}
					aria-haspopup="dialog"
					onClick={props.compare.open}
				>
					{text}
				</button>
			</th>
		);
	}
	// A group that is a number is written as a number is, never cut; one with no value is named as that.
	return isValue(column) || (isNumeric(column) && cell !== null) ? (
		<ValueCell cell={cell} column={column} at={at} mark={mark} />
	) : (
		<WordCell cell={cell} column={column} at={at} mark={mark} />
	);
}
