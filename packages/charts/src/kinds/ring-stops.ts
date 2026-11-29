import { exactText } from "../data/digits";
import { pairKey, textOrder } from "../data/rows";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { firstFew } from "../describe";
import {
	arcOutline,
	type Point,
	pointOn,
	type RingPiece,
	ribbonAlong,
	ribbonOutline,
} from "../marks/ring";
import { outlineHolds } from "../scene/nearest";
import type { Hover, HoverColumn, HoverItem, HoverStop } from "../scene/types";
import type { Graph, Piece, Ribbon, Thing } from "./ring-graph";
import { amountOf } from "./ring-labels";
import { colorOf, type Painted } from "./ring-marks";
import type { Named } from "./ring-names";

// What a pointer finds on a ring, and the table a screen reader reads. A piece's stop says all
// its thing sent or received and each link that leaves or reaches it; a ribbon's says its link.
// A ring is read one thing at a time, so each stop names the marks that stand with it when the
// rest fade back (`alone`): a piece with its ribbons, a ribbon with its two pieces. Every
// ribbon's stop stands at one place, the middle of the picture, and is found by its outline: of
// the ribbons a pointer is over, a chart that isolates finds the last listed, and they are
// listed in the order they are drawn, so it finds the one on top, the one it sees. So a ribbon's
// value is said at a spot of its own that no ribbon drawn after it covers, where a pointer finds
// it and a click there opens its link, not one lying over it. The table is
// from by to, a cell a link: a ribbon's stop where the link is drawn, and where it is not, what
// it is and why.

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

/** How far inside its piece a link's value on the piece is said at least: half a pixel along its middle. */
const WITHIN = 0.5;

/**
 * Where on a piece a link at it is said: within the piece, never on its edge (where the ribbon's
 * end lies and a pointer would find the ribbon), level with the middle of the ribbon's end, kept
 * half a pixel inside the piece's ends, or at its middle where it is narrower than a pixel.
 */
function levelOf(end: { from: number; to: number }, arc: RingPiece): number {
	const keep = Math.min(WITHIN / ((arc.inner + arc.outer) / 2), (arc.to - arc.from) / 2);
	return Math.min(arc.to - keep, Math.max(arc.from + keep, (end.from + end.to) / 2));
}

/**
 * What a pointer finds on a piece, and on its name: all its thing sent or received, in its own
 * colour, and each link at it by name, in the colour of the ribbon that draws it, said within
 * the piece level with where that ribbon meets it.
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
		const [ex, ey] = pointOn(arc, (arc.inner + arc.outer) / 2, levelOf(end, arc));
		return {
			key: ribbon.link.key,
			label: linkTitle(ribbon, at.words),
			value: exactText(ribbon.link.value, ribbon.link.digits, at.measure),
			color: colorOf(ribbon.from.thing, at),
			x: ex,
			y: ey,
		};
	});
	const box = at.name?.box;
	const named = box !== undefined && box.width > 0;
	const said = at.note ?? heldNote(thing, at.words);
	return {
		key: piece.key,
		x,
		y,
		title: thing.label,
		...(said === undefined ? {} : { note: said }),
		outline: arcOutline(arc),
		...(named ? { boxes: [box] } : {}),
		alone: [piece.key, ...at.ribbons.map((ribbon) => ribbon.link.key)],
		items: [...totals, ...links],
	};
}

/** How many spots along a ribbon's middle line its value is tried at, from its sending end. */
const SPOTS = 48;

/** A ribbon's outline and the box round it, so a spot outside the box is passed over at once. */
type Shape = {
	outline: readonly Point[];
	left: number;
	top: number;
	right: number;
	bottom: number;
};

const shapeOf = (ribbon: Ribbon): Shape => {
	const outline = ribbonOutline(ribbon.source, ribbon.target);
	const xs = outline.map(([x]) => x);
	const ys = outline.map(([, y]) => y);
	return {
		outline,
		left: Math.min(...xs),
		top: Math.min(...ys),
		right: Math.max(...xs),
		bottom: Math.max(...ys),
	};
};

/** Whether a ribbon's shape holds a spot. */
const holds = (shape: Shape, [x, y]: Point) =>
	x >= shape.left &&
	x <= shape.right &&
	y >= shape.top &&
	y <= shape.bottom &&
	outlineHolds(shape.outline, x, y);

/**
 * Where each ribbon's value is said, in the order they are drawn: the first spot along its
 * middle line from its sending end that it holds and no ribbon drawn after it covers, so a
 * pointer there finds it; where every one is covered, the spot nearest its sending end, on its
 * own piece's edge.
 */
function spotsOf(ribbons: readonly Ribbon[]): Point[] {
	const shapes = ribbons.map((ribbon) => shapeOf(ribbon));
	return ribbons.map((ribbon, i) => {
		const own = shapes[i];
		const later = shapes.slice(i + 1);
		const tried = Array.from({ length: SPOTS - 1 }, (_v, k) =>
			ribbonAlong(ribbon.source, ribbon.target, (k + 1) / SPOTS),
		);
		const clear = tried.find(
			(spot) => own !== undefined && holds(own, spot) && !later.some((shape) => holds(shape, spot)),
		);
		return clear ?? ribbonAlong(ribbon.source, ribbon.target, 0);
	});
}

/**
 * What a pointer finds on a ribbon: its link by name, and how much went that way, in the
 * ribbon's colour. It stands at the middle of the picture, as every ribbon's does, and says its
 * value at its own spot (`spotsOf`).
 */
function ribbonStop(
	ribbon: Ribbon,
	at: Told & { cell: readonly [number, number] | undefined; spot: Point },
): HoverStop {
	const { link, source, target } = ribbon;
	const [x, y] = at.spot;
	return {
		key: link.key,
		...(at.cell === undefined ? {} : { cell: at.cell }),
		x: at.centre[0],
		y: at.centre[1],
		title: linkTitle(ribbon, at.words),
		outline: ribbonOutline(source, target),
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

/** Every ribbon's stop, in the order the ribbons are drawn, each saying its value at its own spot. */
export function ribbonStops(
	ribbons: readonly Ribbon[],
	at: Told & Pick<Table, "cellOf">,
): HoverStop[] {
	const spots = spotsOf(ribbons);
	return ribbons.map((ribbon, i) =>
		ribbonStop(ribbon, { ...at, cell: at.cellOf(ribbon), spot: spots[i] ?? at.centre }),
	);
}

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
function unseenCells(
	at: Sides & Pick<Told, "measure" | "words">,
	moved: ReadonlyMap<string, string>,
) {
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
	at: Sides &
		Pick<Told, "measure" | "words"> & { down?: string | undefined; across?: string | undefined },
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
			cell: (row, column) => cells.get(pairKey(rows[row]?.key ?? "", columns[column]?.key ?? "")),
		},
		cellOf: (ribbon) => {
			const row = rowAt.get(ribbon.from.thing.key);
			const column = columnAt.get(ribbon.to.thing.key);
			return row === undefined || column === undefined ? undefined : [row, column];
		},
	};
}
