import {
	isMark,
	type ResultCell,
	type ResultColumn,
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
import { depthOf, reachOf } from "./table-scale";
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
};

/** What every cell of a row is drawn with. */
export type CellAt = {
	heading: boolean;
	format: CellFormat & { messages: Messages };
	/** The columns drawn beyond their numbers, by column id. */
	measured: ReadonlyMap<string, Measured>;
	/** The value columns written in whole units, by column id (`wholeColumns`). */
	whole: ReadonlySet<string>;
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

/** The tone of a value's bar: the rest in grey, a value below zero in the warning colour, else the first series' colour. */
function toneOf(cell: ResultCell, other: boolean) {
	if (other) return "other";
	return (plotValue(cell) ?? 0) < 0 ? "negative" : "series";
}

/** A value with its bar: the bar in a track every row shares the length of, then the number in room every row shares. */
function Bar({ text, cell, at }: { text: string; cell: ResultCell; at: Measured & CellAt }) {
	const reach = reachOf(cell, at.scale);
	const vars: Vars = {
		"--dd-fill": `${String(Math.round(reach * 1000) / 10)}%`,
		"--dd-chars": String(at.chars),
	};
	return (
		<span className="dd-table-bar" data-tone={toneOf(cell, at.other)} style={vars}>
			<span className="dd-table-bar-track" />
			<span className="dd-table-bar-value">{text}</span>
		</span>
	);
}

/** How deep a cell is shaded, as the style that says so; none for a column that is not shaded, or a cell with no value. */
function shadeOf(cell: ResultCell, how: Measured | undefined): Vars | undefined {
	const depth = how?.heat === undefined ? undefined : depthOf(cell, how.heat);
	return depth === undefined ? undefined : { "--dd-heat": String(Math.round(depth * 100) / 100) };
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

/** What a value cell holds: its bar and number, or its number alone (in a card, as an element of its own, to sit opposite its name). */
function valueBody(text: string, cell: ResultCell, at: CellAt, how: Measured | undefined) {
	if (how?.bar === true) return <Bar text={text} cell={cell} at={{ ...how, ...at }} />;
	return at.cards ? <span className="dd-table-value">{text}</span> : text;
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

/** A cell of a column of values: its number, with its bar or its shade when the column draws one. */
function ValueCell(props: {
	cell: ResultCell;
	column: ResultColumn;
	at: CellAt;
	mark: CellMark | undefined;
}) {
	const { cell, column, at, mark } = props;
	const Tag = at.heading ? "th" : "td";
	// A total, and a cell with no value, are drawn plain: no bar, no shade.
	const how = at.total || cell === null ? undefined : at.measured.get(column.id);
	const text = how?.texts.get(at.place) ?? valueText(cell, column, at);
	const shade = shadeOf(cell, how);
	const went = wentOf(cell, column);
	return (
		<Tag
			data-numeric="true"
			{...betterMark(went)}
			onPointerMove={fullOn(text, props)}
			data-empty={cell === null ? "true" : undefined}
			data-heat={shade === undefined ? undefined : "true"}
			style={shade}
			{...semantics(at)}
		>
			<Marked mark={mark} label={<Label column={column} at={at} />}>
				{valueBody(text, cell, at, how)}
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
	if (typeof cell === "boolean") {
		return (
			<Tag {...semantics(at)}>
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
			{...semantics(at)}
		>
			<Marked mark={mark} label={<Label column={column} at={at} />}>
				{none ? <NoValue text={text} /> : <span className="dd-table-text">{text}</span>}
			</Marked>
		</Tag>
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
