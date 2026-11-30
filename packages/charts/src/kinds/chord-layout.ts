import { textOrder } from "../data/rows";
import type { Env, Header, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { roomFor } from "../layout/dodge";
import { aroundHeight, contentBox } from "../layout/frame";
import { type Point, pointOn } from "../marks/ring";
import type { Box } from "../scene/types";
import { LINE, MARK, TEXT } from "../theme";
import type { Path } from "./flow-data";
import { foldToFit } from "./ring-fold";
import { type Graph, inOrder, type Piece, type Ribbon, sizeOf, type Thing } from "./ring-graph";
import { amountOf, leastName, nameIn } from "./ring-labels";
import { BESIDE, columnHeights, type Edge, type Label, type Named, placeNames } from "./ring-names";
import { boxAround } from "./ring-plot";
import { inside, pastOf, sizesDown, triedOf, withAmountsIf, withinBudget } from "./ring-size";

// Where a chord goes. The ring stands in the middle of the room under the header, as large as
// the room's height allows and its width leaves beside the names, up to a cap. Each thing is a
// piece of the ring as long as what it sends and what it receives together, the pieces parted by
// the gap that parts a whole's pieces, the first starting at twelve o'clock and the rest
// following clockwise. Each link is a ribbon as wide at both ends as its value on that same
// scale: it touches the ring at its sender and stops short of it at its receiver, which is how
// the eye tells which way it runs. Round a piece the ends are ordered by where their partners
// sit, so ribbons to near pieces stay near, and the two directions of a pair lie side by side and
// never cross each other. Where a piece would be too thin for a pointer, a name has no place, or
// the ribbons would be more than the picture's pixels can show, the smallest things fold into
// Other; with no room for a ring at all there is no layout, and the chart is its header and its
// words. The plot is the box of the ring and its names, so when one thing is read alone every
// name but its own fades back with the rest.

/** How thick the ring is. */
const THICK = 10;

/** How far short of its receiver's piece a ribbon stops: enough to see beside an end that touches. */
const SHORT = 4;

/** The least a ring is across: under it the ribbons are too tangled to follow. */
const LEAST = 120;

/** The most a ring is across: past it a ring's ribbons only grow broader. */
const MOST = 440;

/** The narrowest piece a pointer can be expected to find, along the ring's edge. */
const FINDABLE = 4;

/** The most of the width one column of names is given before the ring takes what is left. */
const NAMES = 0.28;

/** The most pieces the largest ring has room for, each findable and parted from the next: whatever the room, no more are tried. */
const PIECES = Math.floor((Math.PI * MOST) / (FINDABLE + MARK.parting));

/** As tall as a chart is asked about when only its width is known: room for any ring and its names. */
const ENDLESS = 1e6;

/** What a chord's layout is read with: its header, its measure, and its words. */
export type ChordRule = { header: Header; measure: Measure; words: AllWords };

export type ChordLayout = {
	/** The box of the ring and its names: every piece, ribbon and name is inside it. */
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
	/** How tall the ring and its names are, down: what the chart asks for under its header. */
	tall: number;
};

/** The ring as placed: its middle, its two radii, and the room each name is cut to. */
type Frame = { content: Box; cx: number; cy: number; inner: number; outer: number; room: number };

/** What a chord is laid out in: the room under its header, its rule, and the room's measurer and width. */
type Room = { content: Box; rule: ChordRule; env: Env };

/** How a chord's names are written: with what each sent and received under it, or alone. */
type Naming = Room & { amounts: boolean };

/** The names as set beside a ring, and the band down they were set in. */
type Placed = { names: Named[]; top: number; tall: number };

/** A ring of a size with its pieces and its names. */
type Ring = { frame: Frame; pieces: Piece[]; set: Placed; size: number };

/** What a thing sent and received, as the line under its name says it. */
function amountsOf(thing: Thing, rule: ChordRule): string {
	const said = { measure: rule.measure, words: rule.words };
	const sent = amountOf(thing.sent, thing.open.sent, said);
	const received = amountOf(thing.received, thing.open.received, said);
	return rule.words.chord.amounts(sent, received);
}

/** How wide a thing's name is written, with its amounts under it where they are. */
const nameWidth = (thing: Thing, at: Naming) =>
	Math.max(
		at.env.measure(thing.label, TEXT.name),
		at.amounts ? at.env.measure(amountsOf(thing, at.rule), TEXT.tick) : 0,
	);

/**
 * The sizes to try a ring at, largest first, and the room every name is cut to: as wide as the
 * widest name, up to a share of the width, and less in a narrow room, which cuts its names
 * shorter before it gives up its ring. The largest is as large as the room's height allows with
 * a name above and below, and as its width leaves beside the shortest a name may be cut to; the
 * least is the size beside which every name surely fits, cut to its room, wherever it stands.
 * Nothing where that least is under the least a ring is drawn at.
 */
function sizesOf(graph: Graph, at: Naming): { sizes: number[]; room: number } | undefined {
	const { content } = at;
	const least = Math.max(0, ...graph.things.map((thing) => leastName(thing, at)));
	const widest = Math.max(0, ...graph.things.map((thing) => nameWidth(thing, at)));
	const wanted = Math.min(widest, NAMES * content.width);
	const room = Math.max(least, Math.min(wanted, (content.width - LEAST) / 2 - BESIDE));
	const tall = content.height - 2 * pastOf(at.amounts);
	const most = Math.min(MOST, tall, content.width - 2 * (least + BESIDE));
	const sure = Math.min(most, content.width - 2 * (room + BESIDE));
	return sure < LEAST ? undefined : { sizes: sizesDown(most, sure), room };
}

/** A ring of a size in the middle of the room. */
const frameAt = (side: number, room: number, content: Box): Frame => ({
	content,
	cx: content.x + content.width / 2,
	cy: content.y + content.height / 2,
	inner: side / 2 - THICK,
	outer: side / 2,
	room,
});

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

/**
 * Each piece's name, cut to its column, on the side its middle is on, with its amounts under it
 * where the names wear them: none where a name has no room.
 */
function labelsOf(pieces: readonly Piece[], frame: Frame, at: Naming) {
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
			...(at.amounts ? { under: amountsOf(piece.thing, at.rule) } : {}),
		};
	});
	return labels.every((label) => label !== undefined) ? labels : undefined;
}

/**
 * The names set beside the ring, between a top and a bottom as far from its middle as the ring
 * and a name past it reach, or as its taller column of names needs: none where that is taller
 * than the room.
 */
function namesOf(pieces: readonly Piece[], frame: Frame, at: Naming): Placed | undefined {
	const labels = labelsOf(pieces, frame, at);
	if (labels === undefined) return undefined;
	const tallest = Math.max(...columnHeights(labels));
	const half = Math.max(frame.outer + pastOf(at.amounts), tallest / 2);
	const { content } = frame;
	if (frame.cy - half < content.y - 0.01 || frame.cy + half > content.y + content.height + 0.01)
		return undefined;
	const edge: Edge = { cx: frame.cx, cy: frame.cy, outer: frame.outer, reach: frame.outer };
	const sides = { left: edge, right: edge, top: frame.cy - half, bottom: frame.cy + half };
	return { names: placeNames(labels, { ...sides, env: at.env }), top: sides.top, tall: 2 * half };
}

/** A turn of the ring: from one angle clockwise to another. */
type Turn = { from: number; to: number };

/**
 * Where each link leaves its sender's piece and where it reaches its receiver's. Along a piece,
 * clockwise, its partners come in the order they are met going back round the ring from it, so
 * the last end is the one for the next piece on; and for one partner, what the piece sends it
 * comes before what it receives from it, so the pair's two ribbons lie side by side.
 */
function endsOf(pieces: readonly Piece[], links: readonly Path[]) {
	const place = new Map(pieces.map((piece, i) => [piece.key, i]));
	const out = Map.groupBy(links, (link) => link.from);
	const into = Map.groupBy(links, (link) => link.to);
	const leaves = new Map<string, Turn>();
	const reaches = new Map<string, Turn>();
	for (const [i, piece] of pieces.entries()) {
		const back = (key: string) => (i - (place.get(key) ?? 0) + pieces.length) % pieces.length;
		const ends = [
			...(out.get(piece.key) ?? []).map((link) => ({ link, back: back(link.to), leaves: true })),
			...(into.get(piece.key) ?? []).map((link) => ({
				link,
				back: back(link.from),
				leaves: false,
			})),
		].toSorted((a, b) => a.back - b.back || Number(b.leaves) - Number(a.leaves));
		// A share of the piece, not a turn a unit: a value too small to divide by does not run off.
		const turn = piece.arc.to - piece.arc.from;
		let from = piece.arc.from;
		for (const end of ends) {
			const to = from + (end.link.value / sizeOf(piece.thing)) * turn;
			(end.leaves ? leaves : reaches).set(end.link.key, { from, to });
			from = to;
		}
	}
	return { leaves, reaches };
}

/** Every ribbon, largest first, ties by key: touching the ring where it leaves, short of it where it arrives. */
function ribbonsOf(pieces: readonly Piece[], links: readonly Path[], frame: Frame): Ribbon[] {
	const { leaves, reaches } = endsOf(pieces, links);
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
				},
			];
		})
		.toSorted((a, b) => b.link.value - a.link.value || textOrder(a.link.key, b.link.key));
}

/** A ring of a size, its pieces and its names: nothing where a piece is too thin or a name has no place down its side. */
function ringAt(graph: Graph, side: number, at: Naming & { room: number }): Ring | undefined {
	const frame = frameAt(side, at.room, at.content);
	const pieces = piecesOf(graph, frame);
	if (pieces.length < 2 || crowded(pieces, frame)) return undefined;
	const set = namesOf(pieces, frame, at);
	return set === undefined ? undefined : { frame, pieces, set, size: side };
}

/**
 * The largest ring whose names all stand inside the room, its pieces and names. A smaller ring
 * only thins its pieces and leaves its names as tall, so where the largest has a piece too thin
 * or a name with no place down its side, none does.
 */
function largestRing(graph: Graph, at: Naming): Ring | undefined {
	const sizes = sizesOf(graph, at);
	if (sizes === undefined) return undefined;
	for (const side of triedOf(sizes.sizes, graph)) {
		const ring = ringAt(graph, side, { ...at, room: sizes.room });
		if (ring === undefined || inside(ring.set.names, at.content)) return ring;
	}
	return undefined;
}

/** A graph laid out as it is, none of it folded further: nothing where it does not fit. */
function drawnOf(graph: Graph, at: Room): ChordLayout | undefined {
	const ring = withAmountsIf(
		largestRing(graph, { ...at, amounts: true }),
		largestRing(graph, { ...at, amounts: false }),
	);
	if (ring === undefined) return undefined;
	const { frame, pieces, set } = ring;
	const ribbons = ribbonsOf(pieces, graph.links, frame);
	if (!withinBudget({ pieces, ribbons, names: set.names }, at.env.width)) return undefined;
	const round = { cx: frame.cx, cy: frame.cy, outer: frame.outer };
	return {
		plot: boxAround([round], set.names, { top: set.top, tall: set.tall }),
		centre: [frame.cx, frame.cy],
		pieces,
		ribbons,
		names: set.names,
		graph,
		tall: set.tall,
	};
}

/**
 * Where a chord's pieces, ribbons and names go: with every thing its own piece where they fit,
 * else with the smallest folded into Other, one more at a time, until they do. Nothing when
 * there is no room for a ring, or nothing to draw.
 */
export function layoutOf(graph: Graph, rule: ChordRule, env: Env): ChordLayout | undefined {
	const content = contentBox(env, rule.header);
	const lines = roomFor(LINE.pair, { min: content.y, max: content.y + content.height, gap: 0 });
	const most = Math.min(2 * lines, PIECES);
	return foldToFit(graph, { words: rule.words, most }, (folded) =>
		drawnOf(folded, { content, rule, env }),
	);
}

/**
 * How tall a chord asks to be at its width, whatever height it is given: its header and the
 * ring and names it draws with all the height it could want. None where the width has no room
 * for a ring, or there is nothing to draw.
 */
export function naturalOf(graph: Graph, rule: ChordRule, env: Env): number | undefined {
	const layout = layoutOf(graph, rule, { ...env, height: ENDLESS });
	return layout === undefined ? undefined : aroundHeight(rule.header) + layout.tall;
}
