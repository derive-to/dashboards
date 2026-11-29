import { exactText } from "../data/digits";
import { pairKey, textOrder } from "../data/rows";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { firstFew } from "../describe";
import { arcOutline, type Point, pointOn, ribbonMiddle, ribbonOutline } from "../marks/ring";
import type { Hover, HoverColumn, HoverItem, HoverStop } from "../scene/types";
import type { Graph, Piece, Ribbon, Thing } from "./ring-graph";
import { amountOf } from "./ring-labels";
import { colorOf, type Painted } from "./ring-marks";
import type { Named } from "./ring-names";

// What a pointer finds on a ring, and the table a screen reader reads. A piece's stop says all
// its thing sent or received and each link that leaves or reaches it; a ribbon's says its link.
// A ring is read one thing at a time, so each stop names the marks that stand with it when the
// rest fade back (`alone`): a piece with its ribbons, a ribbon with its two pieces. Every
// ribbon's stop stands at one place, the middle of the picture: a pointer finds, of the ribbons
// it is over, the nearest, the first of two as near, and they are listed from the top one down,
// so it finds the one it sees. The table is from by to, a cell a link: a ribbon's stop where the
// link is drawn, and where it is not, what it is and why.

/** What a ring's stops are said with: its measure, its words, its colours, and the middle of the picture. */
export type Told = Painted & { measure: Measure; words: AllWords; centre: Point };

/** Which of a thing's two amounts a piece stands for: both on a chord, one on each side of a loom. */
export type Says = "sent" | "received";

/** A link's name as a tooltip and the table write it: "Starter to Team". */
const linkTitle = (ribbon: Ribbon, words: AllWords) =>
	words.chord.link(ribbon.from.thing.label, ribbon.to.thing.label);

/** What an Other holds, said beside its name: the first few by name, the rest counted in the host's words. */
const heldNote = (thing: Thing, words: AllWords): string | undefined =>
	thing.holds.length === 0
		? undefined
		: firstFew(thing.holds, (one) => one.label, { more: words.more });

/** What a piece's stop is worked out from: the ribbons at it, its name beside the ring, and which amounts it says. */
type PieceAt = Told & {
	ribbons: readonly Ribbon[];
	name: Named | undefined;
	says: readonly Says[];
	/** Said beside its name: the side of a loom it is on. */
	note?: string | undefined;
};

/**
 * What a pointer finds on a piece, and on its name: all its thing sent or received, in its own
 * colour, and each link at it by name, in the colour of the ribbon that draws it, where that
 * ribbon meets the piece.
 */
export function pieceStop(piece: Piece, at: PieceAt): HoverStop {
	const { thing, arc } = piece;
	const [x, y] = pointOn(arc, (arc.inner + arc.outer) / 2, (arc.from + arc.to) / 2);
	const color = colorOf(thing, at);
	const totals = at.says.map((side) => ({
		key: side,
		label: at.words.chord[side],
		value: amountOf(thing[side], thing.open[side], at),
		color,
		x,
		y,
	}));
	const links = at.ribbons.map((ribbon): HoverItem => {
		const end = ribbon.from === piece ? ribbon.source : ribbon.target;
		const [ex, ey] = pointOn(end, end.radius, (end.from + end.to) / 2);
		return {
			key: ribbon.link.key,
			label: linkTitle(ribbon, at.words),
			value: exactText(ribbon.link.value, ribbon.link.digits, at.measure),
			color: colorOf(ribbon.from.thing, at),
			x: ex,
			y: ey,
		};
	});
	const named = at.name !== undefined && at.name.box.width > 0;
	const said = at.note ?? heldNote(thing, at.words);
	return {
		key: piece.key,
		x,
		y,
		title: thing.label,
		...(said === undefined ? {} : { note: said }),
		outline: arcOutline(arc),
		...(named ? { boxes: [at.name.box] } : {}),
		alone: [piece.key, ...at.ribbons.map((ribbon) => ribbon.link.key)],
		items: [...totals, ...links],
	};
}

/**
 * What a pointer finds on a ribbon: its link by name, and how much went that way, in the
 * ribbon's colour. It stands at the middle of the picture, as every ribbon's does, and says its
 * value at the middle of its own run.
 */
export function ribbonStop(
	ribbon: Ribbon,
	at: Told & { cell: readonly [number, number] | undefined },
): HoverStop {
	const { link, source, target, way } = ribbon;
	const [x, y] = ribbonMiddle(source, target, way);
	return {
		key: link.key,
		...(at.cell === undefined ? {} : { cell: at.cell }),
		x: at.centre[0],
		y: at.centre[1],
		title: linkTitle(ribbon, at.words),
		outline: ribbonOutline(source, target, way),
		alone: [link.key, ribbon.from.key, ribbon.to.key],
		items: [
			{
				key: "value",
				label: at.measure.label,
				value: exactText(link.value, link.digits, at.measure),
				color: colorOf(ribbon.from.thing, at),
				x,
				y,
			},
		],
	};
}

/** The ribbons from the top one down: the last drawn first. */
export const fromTop = (ribbons: readonly Ribbon[]): Ribbon[] => ribbons.toReversed();

/** A ring's table: its rows and columns, the cell each ribbon's stop is, and what a cell with no stop says. */
export type Table = {
	matrix: NonNullable<Hover["matrix"]>;
	cellOf: (ribbon: Ribbon) => readonly [number, number] | undefined;
};

/** What the table's two sides are made from: the pieces that send and those that receive, and the graph as given and as drawn. */
type Sides = {
	from: readonly Piece[];
	to: readonly Piece[];
	/** Everything given, none of it folded, and the graph as drawn. */
	given: Graph;
	drawn: Graph;
	/** Whether both sides are one list of things (a chord), so a thing with no piece is a row and a column. */
	square: boolean;
};

/** The things on one side of the table: those with a piece, in its order, then those with none, by key. */
function sideOf(
	pieces: readonly Piece[],
	rest: readonly string[],
	nameOf: (key: string) => string,
): HoverColumn[] {
	const drawn = pieces.map((piece) => ({ key: piece.thing.key, label: piece.thing.label }));
	const has = new Set(drawn.map((one) => one.key));
	const more = [...new Set(rest)].filter((key) => !has.has(key)).toSorted(textOrder);
	return [...drawn, ...more.map((key) => ({ key, label: nameOf(key) }))];
}

/**
 * What the cells with no ribbon say, by their two things: what stayed, as a value; a link of zero
 * or below, as its value; a link with no value, in the host's words for that. A link a ribbon
 * draws is its stop's to say.
 */
function unseenCells(at: Sides & Pick<Told, "measure" | "words">, moved: ReadonlyMap<string, string>) {
	const cells = new Map<string, string>();
	const through = (key: string) => moved.get(key) ?? key;
	const drawn = new Set(at.drawn.links.map((link) => link.key));
	for (const one of at.given.unseen) {
		const key = pairKey(through(one.from), through(one.to));
		const text =
			one.value === undefined
				? at.words.unvalued
				: exactText(one.value.value, one.value.digits, at.measure);
		if (!drawn.has(key) && !cells.has(key)) cells.set(key, text);
	}
	for (const stay of at.drawn.stays)
		cells.set(stay.key, exactText(stay.value, stay.digits, at.measure));
	return cells;
}

/**
 * The table a ring is read as: from down its side, to across its top. Each thing with a piece is
 * a row or a column in the piece's order; after them, each thing a link with nothing to draw
 * names, and each the host lists that no link has, so every link given has a cell.
 */
export function tableOf(
	at: Sides & Pick<Told, "measure" | "words"> & { down?: string | undefined; across?: string | undefined },
): Table {
	const other = at.drawn.things.find((thing) => thing.holds.length > 0);
	const moved = new Map((other?.holds ?? []).map((thing) => [thing.key, other?.key ?? thing.key]));
	const through = (key: string) => moved.get(key) ?? key;
	// An Other with no piece of its own (all it holds moved only among themselves) is still a row.
	const aside = [...at.given.unseen, ...at.drawn.stays];
	const unlinked = at.given.unlinked.map((node) => node.key);
	const sent = [...aside.map((one) => through(one.from)), ...unlinked];
	const received = [...aside.map((one) => through(one.to)), ...unlinked];
	const labels = new Map(at.drawn.things.map((thing) => [thing.key, thing.label]));
	const nameOf = (key: string) => labels.get(key) ?? at.given.nameOf(key);
	const rows = sideOf(at.from, at.square ? [...sent, ...received] : sent, nameOf);
	const columns = at.square ? rows : sideOf(at.to, received, nameOf);
	const cells = unseenCells(at, moved);
	const rowAt = new Map(rows.map((row, i) => [row.key, i]));
	const columnAt = new Map(columns.map((column, i) => [column.key, i]));
	return {
		matrix: {
			rows,
			columns,
			heading: at.measure.label,
			...(at.down === undefined ? {} : { down: at.down }),
			...(at.across === undefined ? {} : { across: at.across }),
			cell: (row, column) =>
				cells.get(pairKey(rows[row]?.key ?? "", columns[column]?.key ?? "")),
		},
		cellOf: (ribbon) => {
			const row = rowAt.get(ribbon.from.thing.key);
			const column = columnAt.get(ribbon.to.thing.key);
			return row === undefined || column === undefined ? undefined : [row, column];
		},
	};
}
