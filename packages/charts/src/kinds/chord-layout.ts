import { textOrder } from "../data/rows";
import type { Env, Header, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { roomFor } from "../layout/dodge";
import { aroundHeight, contentBox } from "../layout/frame";
import { type Point, pointOn } from "../marks/ring";
import type { Box } from "../scene/types";
import { LINE, MARK, TEXT } from "../theme";
import type { Path } from "./flow-data";
import { foldOf } from "./ring-fold";
import { bySize, type Graph, inOrder, type Piece, type Ribbon, sizeOf } from "./ring-graph";
import { amountOf, leastName, nameIn } from "./ring-labels";
import { BESIDE, KNEE, type Label, type Named, namesFit, placeNames, widthOf } from "./ring-names";

// Where a chord goes. The ring stands in the middle of the room under the header, as wide as the
// room is tall (up to a cap), less the two columns of names beside it. Each thing is a piece of
// the ring as long as what it sends and what it receives together, the pieces parted by the gap
// that parts a whole's pieces, the first starting at twelve o'clock and the rest following
// clockwise. Each link is a ribbon as wide at both ends as its value on that same scale: it
// touches the ring at its sender and stops short of it at its receiver, which is how the eye
// tells which way it runs. Round a piece the ends are ordered by where their partners sit, so
// ribbons to near pieces stay near, and the two directions of a pair lie side by side and never
// cross each other. Where a piece would be too thin for a pointer, or a name has no place, the
// smallest things fold into Other; with no room for a ring at all there is no layout, and the
// chart is its header and its words.

/** How thick the ring is. */
const THICK = 10;

/** How far short of its receiver's piece a ribbon stops: enough to see beside an end that touches. */
const SHORT = 4;

/** The least a ring is across: under it the ribbons are too tangled to follow. */
const LEAST = 120;

/** The most room down a chord takes: past it a ring's ribbons only grow broader. */
const MOST = 460;

/** The narrowest piece a pointer can be expected to find, along the ring's edge. */
const FINDABLE = 4;

/** The most of the width one column of names is given before the ring takes what is left. */
const NAMES = 0.28;

/** What a chord's layout is read with: its header, its measure, and its words. */
export type ChordRule = { header: Header; measure: Measure; words: AllWords };

export type ChordLayout = {
	/** The ring's own square: every piece and ribbon is inside it, and every name outside it. */
	plot: Box;
	/** The ring's middle. */
	centre: Point;
	/** The pieces, clockwise from twelve o'clock. */
	pieces: Piece[];
	/** The ribbons, largest first: the order they are drawn in, so a small one lies on top. */
	ribbons: Ribbon[];
	names: Named[];
	/** The graph as drawn: its smallest things folded into Other where there was no room for each. */
	graph: Graph;
	/** How tall a chord asks to be at this width: a square, up to the cap, under its header. */
	natural: number;
};

/** The ring as placed: its middle, its two radii, and the room each column of names has. */
type Frame = { content: Box; cx: number; cy: number; inner: number; outer: number; room: number };

/** How tall a chord asks to be at a width, under its header: none where the width has no room for a ring. */
export function naturalOf(env: Env, header: Header): { natural?: number } {
	const least = LEAST + 2 * (BESIDE + env.measure("Abc…", TEXT.name));
	return env.width < least ? {} : { natural: aroundHeight(header) + Math.min(env.width, MOST) };
}

/**
 * Where the ring stands for some things: as wide as the room is tall, less the columns their
 * names want (no more than a share of the width each), and never under the least a ring is
 * drawn at, the names cut to the room that leaves. Nothing with no room for that.
 */
function frameOf(graph: Graph, at: { content: Box; rule: ChordRule; env: Env }): Frame | undefined {
	const { content, env } = at;
	const tall = Math.min(MOST, content.height) - 2 * (KNEE + 1);
	const names = graph.things.map((thing) => env.measure(thing.label, TEXT.name));
	const least = Math.max(0, ...graph.things.map((thing) => leastName(thing, at)));
	const column = Math.max(least, Math.min(Math.max(0, ...names), NAMES * content.width));
	const side = Math.max(LEAST, Math.min(tall, content.width - 2 * (column + BESIDE)));
	const room = (content.width - side) / 2 - BESIDE;
	if (tall < LEAST || room < least) return undefined;
	return {
		content,
		cx: content.x + content.width / 2,
		cy: content.y + content.height / 2,
		inner: side / 2 - THICK,
		outer: side / 2,
		room,
	};
}

/** The pieces round the ring: each thing's turn its share of all sent and received, less the gaps. */
function piecesOf(graph: Graph, frame: Frame): Piece[] {
	const things = inOrder(graph.things, sizeOf).filter((thing) => sizeOf(thing) > 0);
	const gap = MARK.parting / frame.outer;
	const whole = things.reduce((sum, thing) => sum + sizeOf(thing), 0);
	const room = Math.max(0, 2 * Math.PI - gap * things.length);
	let from = gap / 2;
	return things.map((thing) => {
		const to = from + room * (sizeOf(thing) / whole);
		const arc = { cx: frame.cx, cy: frame.cy, inner: frame.inner, outer: frame.outer, from, to };
		from = to + gap;
		return { key: thing.key, thing, arc };
	});
}

/**
 * Whether some thing's own piece is too thin for a pointer and there is an Other to take it, or
 * another as thin to fold with it. A lone one keeps its piece, found by its name beside it.
 */
function crowded(pieces: readonly Piece[], frame: Frame): boolean {
	const thin = pieces.filter(
		({ thing, arc }) => !thing.other && (arc.to - arc.from) * frame.outer < FINDABLE,
	);
	return thin.length >= 2 || (thin.length === 1 && pieces.some((piece) => piece.thing.other));
}

/** Each piece's name, cut to its column, on the side its middle is on: none where a name has no room. */
function labelsOf(pieces: readonly Piece[], frame: Frame, at: { rule: ChordRule; env: Env }) {
	const labels = pieces.map((piece): Label | undefined => {
		const middle = (piece.arc.from + piece.arc.to) / 2;
		const name = nameIn(piece.thing, frame.room, at);
		if (name === undefined) return undefined;
		return {
			key: piece.key,
			side: Math.sin(middle) >= 0 ? "right" : "left",
			from: pointOn(frame, frame.outer, middle),
			out: [Math.sin(middle), -Math.cos(middle)],
			name,
		};
	});
	return labels.every((label) => label !== undefined) ? labels : undefined;
}

/**
 * The names beside the ring: each with what it sent and received under it where every such line
 * fits its column and every name still has a place, else the names alone; nothing where the
 * names alone have no place.
 */
function namesOf(pieces: readonly Piece[], frame: Frame, at: { rule: ChordRule; env: Env }) {
	const labels = labelsOf(pieces, frame, at);
	if (labels === undefined) return undefined;
	const { content } = frame;
	const columns = {
		left: frame.cx - frame.outer - BESIDE,
		right: frame.cx + frame.outer + BESIDE,
		top: content.y,
		bottom: content.y + content.height,
	};
	const { words, measure } = at.rule;
	const said = { measure, words };
	const amounts = labels.map((label, i) => {
		const thing = pieces[i]?.thing;
		if (thing === undefined) return label;
		const sent = amountOf(thing.sent, thing.open.sent, said);
		const received = amountOf(thing.received, thing.open.received, said);
		return { ...label, under: words.chord.amounts(sent, received) };
	});
	const roomy = amounts.every((label) => widthOf(label, at.env) <= frame.room);
	if (roomy && namesFit(amounts, columns)) return placeNames(amounts, { ...columns, env: at.env });
	return namesFit(labels, columns) ? placeNames(labels, { ...columns, env: at.env }) : undefined;
}

/** A turn of the ring: from one angle clockwise to another. */
type Turn = { from: number; to: number };

/**
 * Where each link leaves its sender's piece and where it reaches its receiver's. Along a piece,
 * clockwise, its partners come in the order they are met going back round the ring from it, so
 * the last end is the one for the next piece on; and for one partner, what the piece sends it
 * comes before what it receives from it, so the pair's two ribbons lie side by side.
 */
function endsOf(pieces: readonly Piece[], links: readonly Path[], perUnit: number) {
	const place = new Map(pieces.map((piece, i) => [piece.key, i]));
	const out = Map.groupBy(links, (link) => link.from);
	const into = Map.groupBy(links, (link) => link.to);
	const leaves = new Map<string, Turn>();
	const reaches = new Map<string, Turn>();
	for (const [i, piece] of pieces.entries()) {
		const back = (key: string) => (i - (place.get(key) ?? 0) + pieces.length) % pieces.length;
		const ends = [
			...(out.get(piece.key) ?? []).map((link) => ({ link, back: back(link.to), leaves: true })),
			...(into.get(piece.key) ?? []).map((link) => ({ link, back: back(link.from), leaves: false })),
		].toSorted((a, b) => a.back - b.back || Number(b.leaves) - Number(a.leaves));
		let from = piece.arc.from;
		for (const end of ends) {
			const to = from + end.link.value * perUnit;
			(end.leaves ? leaves : reaches).set(end.link.key, { from, to });
			from = to;
		}
	}
	return { leaves, reaches };
}

/** Every ribbon, largest first, ties by key: touching the ring where it leaves, short of it where it arrives. */
function ribbonsOf(pieces: readonly Piece[], links: readonly Path[], frame: Frame): Ribbon[] {
	const [first] = pieces;
	if (first === undefined) return [];
	const perUnit = (first.arc.to - first.arc.from) / sizeOf(first.thing);
	const { leaves, reaches } = endsOf(pieces, links, perUnit);
	const byKey = new Map(pieces.map((piece) => [piece.key, piece]));
	const centre = { cx: frame.cx, cy: frame.cy };
	return links
		.flatMap((link): Ribbon[] => {
			const from = byKey.get(link.from);
			const to = byKey.get(link.to);
			const source = leaves.get(link.key);
			const target = reaches.get(link.key);
			if (from === undefined || to === undefined || source === undefined || target === undefined)
				return [];
			return [
				{
					link,
					from,
					to,
					source: { ...centre, radius: frame.inner, ...source },
					target: { ...centre, radius: frame.inner - SHORT, ...target },
					way: "through",
				},
			];
		})
		.toSorted((a, b) => b.link.value - a.link.value || textOrder(a.link.key, b.link.key));
}

/** A graph laid out as it is, none of it folded further: nothing where it does not fit. */
function drawnOf(
	graph: Graph,
	at: { content: Box; rule: ChordRule; env: Env },
): ChordLayout | undefined {
	const frame = frameOf(graph, at);
	if (frame === undefined) return undefined;
	const pieces = piecesOf(graph, frame);
	if (pieces.length < 2 || crowded(pieces, frame)) return undefined;
	const names = namesOf(pieces, frame, at);
	if (names === undefined) return undefined;
	const side = 2 * frame.outer;
	return {
		plot: { x: frame.cx - frame.outer, y: frame.cy - frame.outer, width: side, height: side },
		centre: [frame.cx, frame.cy],
		pieces,
		ribbons: ribbonsOf(pieces, graph.links, frame),
		names,
		graph,
		natural: aroundHeight(at.rule.header) + Math.min(at.env.width, MOST),
	};
}

/**
 * How many things to try keeping as their own, most first: every one, then one fewer each time.
 * No more than have names' room down both sides to begin with; and never all but one where there
 * is no Other yet, since a fold of one thing alone into an Other of its own would only rename it.
 */
function keepsOf(count: number, most: number, other: boolean): number[] {
	const first = Math.min(count, Math.max(1, most));
	if (count === 0) return [0];
	return Array.from({ length: first }, (_v, i) => first - i).filter(
		(keep) => other || first < count || keep !== count - 1,
	);
}

/**
 * Where a chord's pieces, ribbons and names go: with every thing its own piece where they fit,
 * else with the smallest folded into Other, one more at a time, until they do. Nothing when
 * there is no room for a ring, or nothing to draw.
 */
export function layoutOf(graph: Graph, rule: ChordRule, env: Env): ChordLayout | undefined {
	const content = contentBox(env, rule.header);
	const ranked = bySize(graph.things, sizeOf).map((thing) => thing.key);
	const lines = roomFor(LINE.pair, { min: content.y, max: content.y + content.height, gap: 0 });
	const other = graph.things.some((thing) => thing.other);
	let folded = graph;
	for (const keep of keepsOf(ranked.length, 2 * lines, other)) {
		// Each try folds what the one before left: Other only ever takes more.
		folded = foldOf(folded, new Set(ranked.slice(0, keep)), rule.words);
		const drawn = drawnOf(folded, { content, rule, env });
		if (drawn !== undefined) return drawn;
	}
	return undefined;
}
