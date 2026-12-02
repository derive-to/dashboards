import { pairKey, textOrder } from "../data/rows";
import type { Env, Header, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { roomFor } from "../layout/dodge";
import { aroundHeight, contentBox } from "../layout/frame";
import { type Point, pointOn, type RingEnd } from "../marks/ring";
import type { Box } from "../scene/types";
import { LINE, MARK, SPACE, TEXT } from "../theme";
import type { Path } from "./flow-data";
import { foldToFit } from "./ring-fold";
import type { Graph, Piece, Ribbon, Thing } from "./ring-graph";
import { amountOf, leastName, nameIn } from "./ring-labels";
import { BESIDE, columnHeights, type Edge, type Label, type Named, placeNames } from "./ring-names";
import { boxAround } from "./ring-plot";
import { inside, pastOf, sizesDown, triedOf, withAmountsIf, withinBudget } from "./ring-size";

// Where a loom goes. It is one ring cut down its middle and its halves pulled apart: everything
// that sends is a piece of the left half, as long as what it sends, and everything that receives
// is a piece of the right half, as long as what it receives, both on one scale, so a ribbon is as
// wide where it leaves as where it arrives. Each half reaches up and down from level by the same
// turn, so the pieces stand round its curve from the top down. Where the two sides name the same
// things, both take one order (the host's, else by what each sends), so what stayed runs across
// to its own height and a ribbon that climbs or falls moved up or down the order; else each side
// is largest at the top. Within a piece the ribbons are ordered by where they go (on the left) or
// where they came from (on the right), top first, so none crosses another of its own piece. The
// names stand close round each half, left of the left and right of the right, with what each sent
// or received under it where that costs the halves little of their size; a word over each half
// may name its side. Where a piece is too thin for a pointer, a name has no place, or the ribbons
// are more than the picture's pixels can show, the smallest things fold into Other on both sides.

/** How thick each half ring is: the chord's ring. */
const THICK = 10;

/** How far up and down from level each half reaches: seventy degrees, so its ends stand clear of the middle. */
const SPAN = (7 * Math.PI) / 18;

/** How far apart the two halves' middles are pulled, as a share of their radius: room for ribbons to cross. */
const APART = 0.4;

/** The least the halves are tall: under it the ribbons are too tangled to follow. */
const LEAST = 100;

/** The most the halves are tall: past it the ribbons only grow broader. */
const MOST = 440;

/** The narrowest piece a pointer can be expected to find, along the ring's edge. */
const FINDABLE = 4;

/** The most of the width one column of names is given before the halves take what is left. */
const NAMES = 0.33;

/** The room a word over a side takes, its line and the gap under it. */
const HEAD = LINE.tick + SPACE.value;

/** The most pieces the tallest half has room for, each findable and parted from the next: whatever the room, no more are tried. */
const PIECES = Math.floor(((2 * SPAN) / (2 * Math.sin(SPAN))) * (MOST / (FINDABLE + MARK.parting)));

/** As tall as a chart is asked about when only its width is known: room for any loom and its names. */
const ENDLESS = 1e6;

/** What a loom's layout is read with: its header, its measure, its words and the words over its sides. */
export type LoomRule = {
	header: Header;
	measure: Measure;
	words: AllWords;
	fromLabel?: string | undefined;
	toLabel?: string | undefined;
};

/** A word over a side, where it stands and which way it runs from there. */
export type Head = { text: string; x: number; y: number; anchor: "start" | "end" };

export type LoomLayout = {
	/** The box of both halves, their names and the words over them. */
	plot: Box;
	/** The pieces of the left half, top to bottom: what each thing sends. */
	left: Piece[];
	/** The pieces of the right half, top to bottom: what each thing receives. */
	right: Piece[];
	/** The ribbons, largest first: the order they are drawn in, so a small one lies on top. */
	ribbons: Ribbon[];
	names: Named[];
	heads: Head[];
	/** Where the halves' middles are: the left's and the right's. */
	centres: readonly [Point, Point];
	/** The graph as drawn: its smallest things folded into Other where there was no room for each. */
	graph: Graph;
	/** How tall the halves, their names and the words over them are: what the chart asks for under its header. */
	tall: number;
};

/** The halves as placed: each one's middle, their radii, and the room each name is cut to. */
type Frame = {
	content: Box;
	left: Point;
	right: Point;
	inner: number;
	outer: number;
	room: number;
	/** The room kept over the halves for the words over them. */
	head: number;
};

/**
 * What a loom is laid out in, whether its names wear their amounts, and whether a piece too thin
 * for a pointer is let stand (where folding cannot help).
 */
type Naming = { content: Box; rule: LoomRule; env: Env; amounts: boolean; thin: boolean };

/** The names as set beside the halves, and the band down they and the words over them take. */
type Placed = { names: Named[]; top: number; tall: number };

/** The pieces of both halves, and the scale they share. */
type Halves = { left: Piece[]; right: Piece[]; scale: Scale };

/** Halves of a height with their pieces and their names. */
type Loom = { frame: Frame; pieces: Halves; set: Placed; size: number };

/** The key of a thing's piece on the right: apart from its piece on the left, and from any link. */
const receivedKey = (key: string) => pairKey("", key);

/** How tall halves of a radius are. */
const tallOf = (outer: number) => 2 * outer * Math.sin(SPAN);

/** The halves' height that fills a width. */
const heightFor = (wide: number) => (wide / (2 + APART)) * 2 * Math.sin(SPAN);

/** How wide halves of a height are, side to side: the width that height fills. */
const widthFor = (tall: number) => (tall / (2 * Math.sin(SPAN))) * (2 + APART);

/** What a thing sent, on the left, or received, on the right, as the line under its name says it. */
const amountsOf = (thing: Thing, side: "left" | "right", rule: LoomRule) =>
	side === "left"
		? amountOf(thing.sent, thing.open.sent, rule)
		: amountOf(thing.received, thing.open.received, rule);

/** How wide a thing's name is written, with its amounts under it where they are. */
const nameWidth = (thing: Thing, at: Naming) =>
	Math.max(
		at.env.measure(thing.label, TEXT.name),
		at.amounts ? at.env.measure(amountsOf(thing, "left", at.rule), TEXT.tick) : 0,
		at.amounts ? at.env.measure(amountsOf(thing, "right", at.rule), TEXT.tick) : 0,
	);

/** The room kept over the halves for the words over them: none when neither side is named. */
const headOf = (rule: LoomRule) =>
	rule.fromLabel === undefined && rule.toLabel === undefined ? 0 : HEAD;

/**
 * The heights to try the halves at, largest first, and the room every name is cut to, as a
 * chord's are found: the largest the room's height and width allow, down to the height beside
 * which every name surely fits. Nothing where that is under the least the halves are drawn at.
 */
function sizesOf(graph: Graph, at: Naming): { sizes: number[]; room: number } | undefined {
	const { content } = at;
	const least = Math.max(0, ...graph.things.map((thing) => leastName(thing, at)));
	const widest = Math.max(0, ...graph.things.map((thing) => nameWidth(thing, at)));
	const wanted = Math.min(widest, NAMES * content.width);
	// The least halves are wider than they are tall: the room beside them is what their width leaves.
	const room = Math.max(least, Math.min(wanted, (content.width - widthFor(LEAST)) / 2 - BESIDE));
	const tall = content.height - 2 * pastOf(at.amounts) - headOf(at.rule);
	const most = Math.min(MOST, tall, heightFor(content.width - 2 * (least + BESIDE)));
	if (most < LEAST) return undefined;
	// A room cut to the least halves gives them back, to a rounding: never a hair under the least.
	const sure = Math.max(LEAST, Math.min(most, heightFor(content.width - 2 * (room + BESIDE))));
	return { sizes: sizesDown(most, sure), room };
}

/** Halves of a height in the middle of the room, under the words over them. */
function frameAt(size: number, at: Naming & { room: number }): Frame {
	const { content } = at;
	const outer = size / (2 * Math.sin(SPAN));
	const head = headOf(at.rule);
	const cx = content.x + content.width / 2;
	const cy = content.y + (content.height + head) / 2;
	const apart = (APART * outer) / 2;
	return {
		content,
		left: [cx - apart, cy],
		right: [cx + apart, cy],
		inner: outer - THICK,
		outer,
		room: at.room,
		head,
	};
}

/** Whether both sides name some thing: then they take one order. */
const matched = (things: readonly Thing[]) =>
	things.some((thing) => thing.sent.value > 0 && thing.received.value > 0);

/**
 * The order of the things down both sides, where they share one: Other last, then as the host
 * lists them, then by what each sends, then by what each receives, ties by key.
 */
const oneOrder = (a: Thing, b: Thing) =>
	Number(a.other) - Number(b.other) ||
	a.listed - b.listed ||
	b.sent.value - a.sent.value ||
	b.received.value - a.received.value ||
	textOrder(a.key, b.key);

/** The order of one side's things where the sides share none: largest at the top, Other last. */
const bySide = (side: "sent" | "received") => (a: Thing, b: Thing) =>
	Number(a.other) - Number(b.other) || b[side].value - a[side].value || textOrder(a.key, b.key);

/** The things down each side, top first: those that send on the left, those that receive on the right. */
function sidesOf(graph: Graph): { left: Thing[]; right: Thing[] } {
	const shared = matched(graph.things);
	const senders = graph.things.filter((thing) => thing.sent.value > 0);
	const receivers = graph.things.filter((thing) => thing.received.value > 0);
	return {
		left: senders.toSorted(shared ? oneOrder : bySide("sent")),
		right: receivers.toSorted(shared ? oneOrder : bySide("received")),
	};
}

/**
 * One side's pieces, top to bottom, each as long as its share on a scale the two sides share,
 * stacked from the middle of its half outward. Down the left half the angle falls; down the
 * right it rises.
 */
function sideOf(
	things: readonly Thing[],
	how: { frame: Frame; scale: Scale; side: "left" | "right" },
): Piece[] {
	const { frame, scale, side } = how;
	const gap = MARK.parting / frame.outer;
	const amount = (thing: Thing) => (side === "left" ? thing.sent.value : thing.received.value);
	const turnOf = (thing: Thing) => turnFor(amount(thing), scale);
	const used = things.reduce((sum, thing) => sum + turnOf(thing), 0);
	const span = used + gap * Math.max(0, things.length - 1);
	const [cx, cy] = side === "left" ? frame.left : frame.right;
	const ring = { cx, cy, inner: frame.inner, outer: frame.outer };
	let at = side === "left" ? (3 * Math.PI) / 2 + span / 2 : Math.PI / 2 - span / 2;
	return things.map((thing) => {
		const turn = turnOf(thing);
		const [from, to] = side === "left" ? [at - turn, at] : [at, at + turn];
		at = side === "left" ? from - gap : to + gap;
		const key = side === "left" ? thing.key : receivedKey(thing.key);
		return { key, thing, arc: { ...ring, from, to } };
	});
}

/** The scale both halves share: all that went, and the turn it takes. */
type Scale = { total: number; turn: number };

/** The turn an amount takes, as its share of all that went: a total too small to divide by does not run off. */
const turnFor = (amount: number, scale: Scale) => (amount / scale.total) * scale.turn;

/** The pieces of both halves on one scale, the side with less room setting it, and that scale. */
function piecesOf(graph: Graph, frame: Frame): Halves {
	const { left, right } = sidesOf(graph);
	const total = left.reduce((sum, thing) => sum + thing.sent.value, 0);
	const gap = MARK.parting / frame.outer;
	const room = (count: number) => Math.max(0, 2 * SPAN - gap * Math.max(0, count - 1));
	const scale = { total, turn: Math.min(room(left.length), room(right.length)) };
	return {
		left: sideOf(left, { frame, scale, side: "left" }),
		right: sideOf(right, { frame, scale, side: "right" }),
		scale,
	};
}

/**
 * Whether some thing's piece, on either side, is too thin for a pointer and there is an Other to
 * take it, or another thing as thin to fold with it. A lone one keeps its pieces, found by its
 * names beside them.
 */
function crowded(pieces: readonly Piece[], frame: Frame): boolean {
	const thin = new Set(
		pieces
			.filter(({ thing, arc }) => !thing.other && (arc.to - arc.from) * frame.outer < FINDABLE)
			.map((piece) => piece.thing.key),
	);
	return thin.size >= 2 || (thin.size === 1 && pieces.some((piece) => piece.thing.other));
}

/** Split a long name at the last word that fits the first line. */
function wrappedName(thing: Thing, room: number, at: Naming) {
	const name = nameIn(thing, room, at);
	if (name?.full === undefined || thing.holds.length > 0) return { name };
	const words = thing.label.trim().split(/\s+/u);
	let split = 0;
	while (
		split < words.length &&
		at.env.measure(words.slice(0, split + 1).join(" "), TEXT.name) <= room
	)
		split++;
	if (split === 0 || split === words.length) return { name };
	const tail = words.slice(split).join(" ");
	const second = nameIn({ ...thing, label: tail }, room, at)?.text;
	return second === undefined
		? { name }
		: { name: { text: words.slice(0, split).join(" "), full: thing.label }, second };
}

/** The text of a piece stays the same at every radius tried for the same column width. */
type LabelText = Pick<Label, "name" | "second" | "under">;
type LabelFor = (thing: Thing, side: "left" | "right") => LabelText | undefined;

function labelReader(room: number, at: Naming): LabelFor {
	const labels = {
		left: new Map<Thing, LabelText | undefined>(),
		right: new Map<Thing, LabelText | undefined>(),
	};
	return (thing, side) => {
		const cache = labels[side];
		if (cache.has(thing)) return cache.get(thing);
		const { name, second } = wrappedName(thing, room, at);
		const text = name && {
			name,
			...(second === undefined ? {} : { second }),
			...(at.amounts ? { under: amountsOf(thing, side, at.rule) } : {}),
		};
		cache.set(thing, text);
		return text;
	};
}

/** Place the measured text at the middle of its piece at this radius. */
function labelsOf(pieces: readonly Piece[], side: "left" | "right", labelFor: LabelFor) {
	return pieces.map((piece): Label | undefined => {
		const text = labelFor(piece.thing, side);
		if (!text) return undefined;
		const middle = (piece.arc.from + piece.arc.to) / 2;
		return {
			key: piece.key,
			side,
			from: pointOn(piece.arc, piece.arc.outer, middle),
			out: [Math.sin(middle), -Math.cos(middle)],
			...text,
		};
	});
}

/** A half's edge, which its names follow down to its ends. */
const edgeOf = ([cx, cy]: Point, frame: Frame): Edge => ({
	cx,
	cy,
	outer: frame.outer,
	reach: frame.outer * Math.sin(SPAN),
});

/**
 * The names set beside the halves, between a top and a bottom as far from the middle as the
 * halves and a name past them reach, or as the taller column needs: none where a name has no
 * room or that is taller than the room.
 */
function namesOf(
	pieces: Halves,
	frame: Frame,
	at: Naming & { labelFor: LabelFor },
): Placed | undefined {
	const all = [
		...labelsOf(pieces.left, "left", at.labelFor),
		...labelsOf(pieces.right, "right", at.labelFor),
	];
	if (!all.every((label) => label !== undefined)) return undefined;
	const labels = all.flatMap((label) => (label === undefined ? [] : [label]));
	const column = Math.max(...columnHeights(labels));
	const half = Math.max(
		Math.min(
			MOST,
			frame.content.height - frame.head,
			at.env.height === ENDLESS ? column * 1.6 : MOST,
		) / 2,
		tallOf(frame.outer) / 2 + pastOf(at.amounts),
		column / 2,
	);
	const cy = frame.left[1];
	const { content } = frame;
	const top = cy - half - frame.head;
	if (top < content.y - 0.01 || cy + half > content.y + content.height + 0.01) return undefined;
	const sides = {
		left: edgeOf(frame.left, frame),
		right: edgeOf(frame.right, frame),
		top: cy - half,
		bottom: cy + half,
		spread: Math.max(1, (half - pastOf(at.amounts)) / (tallOf(frame.outer) / 2)),
	};
	return { names: placeNames(labels, { ...sides, env: at.env }), top, tall: 2 * half + frame.head };
}

/** A turn of a half: from one angle clockwise to another. */
type Turn = { from: number; to: number };

/**
 * Where each link leaves its sender's piece and reaches its receiver's. Down a left piece its
 * links come in the order of where they go, top first; down a right piece, in the order of
 * where they came from. Down the left half the angle falls, so a left piece is filled from its
 * last angle back; down the right it rises, so a right piece is filled from its first.
 */
function endsOf(pieces: { left: Piece[]; right: Piece[] }, links: readonly Path[], scale: Scale) {
	const rank = (list: readonly Piece[]) => new Map(list.map((piece, i) => [piece.thing.key, i]));
	const down = { left: rank(pieces.left), right: rank(pieces.right) };
	const out = Map.groupBy(links, (link) => link.from);
	const into = Map.groupBy(links, (link) => link.to);
	const leaves = new Map<string, Turn>();
	const reaches = new Map<string, Turn>();
	for (const piece of pieces.left) {
		const own = (out.get(piece.thing.key) ?? []).toSorted(
			(a, b) => (down.right.get(a.to) ?? 0) - (down.right.get(b.to) ?? 0),
		);
		let at = piece.arc.to;
		for (const link of own) {
			leaves.set(link.key, { from: at - turnFor(link.value, scale), to: at });
			at -= turnFor(link.value, scale);
		}
	}
	for (const piece of pieces.right) {
		const own = (into.get(piece.thing.key) ?? []).toSorted(
			(a, b) => (down.left.get(a.from) ?? 0) - (down.left.get(b.from) ?? 0),
		);
		let at = piece.arc.from;
		for (const link of own) {
			reaches.set(link.key, { from: at, to: at + turnFor(link.value, scale) });
			at += turnFor(link.value, scale);
		}
	}
	return { leaves, reaches };
}

/** An end of a ribbon on a half's inner edge. */
const endOn = (piece: Piece, turn: Turn, frame: Frame): RingEnd => ({
	cx: piece.arc.cx,
	cy: piece.arc.cy,
	radius: frame.inner,
	...turn,
});

/** Every ribbon, largest first, ties by key: from its sender's piece on the left to its receiver's on the right. */
function ribbonsOf(
	pieces: { left: Piece[]; right: Piece[]; scale: Scale },
	links: readonly Path[],
	frame: Frame,
) {
	const { leaves, reaches } = endsOf(pieces, links, pieces.scale);
	const senders = new Map(pieces.left.map((piece) => [piece.thing.key, piece]));
	const receivers = new Map(pieces.right.map((piece) => [piece.thing.key, piece]));
	return links
		.flatMap((link): Ribbon[] => {
			const from = senders.get(link.from);
			const to = receivers.get(link.to);
			const source = leaves.get(link.key);
			const target = reaches.get(link.key);
			if (from === undefined || to === undefined || source === undefined || target === undefined)
				return [];
			const ends = { source: endOn(from, source, frame), target: endOn(to, target, frame) };
			return [{ link, from, to, ...ends }];
		})
		.toSorted((a, b) => b.link.value - a.link.value || textOrder(a.link.key, b.link.key));
}

/** The words over the two halves, each over its half's top end, running away from the middle. */
function headsOf(frame: Frame, rule: LoomRule, top: number): Head[] {
	const y = top + LINE.tick / 2;
	const reach = frame.outer * Math.cos(SPAN);
	const left =
		rule.fromLabel === undefined
			? []
			: [{ text: rule.fromLabel, x: frame.left[0] - reach, y, anchor: "end" as const }];
	const right =
		rule.toLabel === undefined
			? []
			: [{ text: rule.toLabel, x: frame.right[0] + reach, y, anchor: "start" as const }];
	return [...left, ...right];
}

/** Halves of a height, their pieces and their names: nothing where a piece is too thin or a name has no place down its side. */
function loomAt(
	graph: Graph,
	size: number,
	at: Naming & { room: number; labelFor: LabelFor },
): Loom | undefined {
	const frame = frameAt(size, at);
	const pieces = piecesOf(graph, frame);
	if (pieces.left.length === 0 || pieces.right.length === 0) return undefined;
	if (!at.thin && crowded([...pieces.left, ...pieces.right], frame)) return undefined;
	const set = namesOf(pieces, frame, at);
	return set === undefined ? undefined : { frame, pieces, set, size };
}

/** The tallest halves whose names all stand inside the room, as a chord's largest ring is found. */
function largestLoom(graph: Graph, at: Naming): Loom | undefined {
	const sizes = sizesOf(graph, at);
	if (sizes === undefined) return undefined;
	const named = { ...at, room: sizes.room, labelFor: labelReader(sizes.room, at) };
	for (const size of triedOf(sizes.sizes, graph)) {
		const loom = loomAt(graph, size, named);
		if (loom === undefined || inside(loom.set.names, at.content)) return loom;
	}
	return undefined;
}

/** A graph laid out as it is, none of it folded further: nothing where it does not fit. */
function drawnOf(graph: Graph, at: Omit<Naming, "amounts">): LoomLayout | undefined {
	const loom = withAmountsIf(
		largestLoom(graph, { ...at, amounts: true }),
		largestLoom(graph, { ...at, amounts: false }),
	);
	if (loom === undefined) return undefined;
	const { frame, pieces, set } = loom;
	const ribbons = ribbonsOf(pieces, graph.links, frame);
	const all = [...pieces.left, ...pieces.right];
	if (!withinBudget({ pieces: all, ribbons, names: set.names }, at.env.width)) return undefined;
	const rings = [frame.left, frame.right].map(([cx, cy]) => ({ cx, cy, outer: frame.outer }));
	const heads = headsOf(frame, at.rule, set.top);
	return {
		plot: boxAround(rings, set.names, { top: set.top, tall: set.tall }),
		left: pieces.left,
		right: pieces.right,
		ribbons,
		names: set.names,
		heads,
		centres: [frame.left, frame.right],
		graph,
		tall: set.tall,
	};
}

/**
 * Where a loom's pieces, ribbons and names go: with every thing its own piece where they fit,
 * else with the smallest folded into Other, one more at a time, until they do. Nothing when
 * there is no room for the halves or their names, or nothing to draw.
 */
export function layoutOf(graph: Graph, rule: LoomRule, env: Env): LoomLayout | undefined {
	const content = contentBox(env, rule.header);
	const lines = roomFor(LINE.pair, { min: content.y, max: content.y + content.height, gap: 0 });
	const fold = { words: rule.words, most: Math.min(lines, PIECES) };
	// A thing thin on one side may be large on the other, and fold last: where no fold leaves
	// every piece wide enough for a pointer, the thin ones stand, found by their names.
	return (
		foldToFit(graph, fold, (folded) => drawnOf(folded, { content, rule, env, thin: false })) ??
		foldToFit(graph, fold, (folded) => drawnOf(folded, { content, rule, env, thin: true }))
	);
}

/**
 * How tall a loom asks to be at its width, whatever height it is given: its header and the
 * halves, names and words over them it draws with all the height it could want. None where the
 * width has no room for the halves, or there is nothing to draw.
 */
export function naturalOf(graph: Graph, rule: LoomRule, env: Env): number | undefined {
	const layout = layoutOf(graph, rule, { ...env, height: ENDLESS });
	return layout === undefined ? undefined : aroundHeight(rule.header) + layout.tall;
}
