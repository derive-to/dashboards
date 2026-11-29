import { exactText, readingOf } from "../data/digits";
import { signAsWritten, topAsWritten } from "../data/format";
import { rankable } from "../data/rows";
import type { Measure, NoMark } from "../data/types";
import { counted, notWholeSaid, shownOf, summary, whyListed } from "../describe";
import type { Hover, HoverStop } from "../scene/types";
import type { ChordAt } from "./chord-marks";
import type { Unseen } from "./flow-data";
import type { Graph } from "./ring-graph";
import { fromTop, pieceStop, ribbonStop, type Table, tableOf } from "./ring-stops";

// What a chord says: the summary for a reader who cannot see it, what a pointer finds on a piece
// or a ribbon, and the table a screen reader reads. The summary speaks of everything given, from
// the same numbers as the picture, whatever had room: how much moved, the largest link, who
// gained most, how much stayed where it was (which is not drawn), and every link with nothing to
// draw, by name and why.

/** What a chord's words are written with: its measure. */
export type Wording = { measure: Measure };

/** A link not drawn by its two things' names. */
const named = (graph: Graph) => (one: { from: string; to: string }) =>
	`${graph.nameOf(one.from)} to ${graph.nameOf(one.to)}`;

/** How much moved between things, as a reader adds it up: at least that, when a link has no value. */
function movedSaid(graph: Graph, measure: Measure): string | undefined {
	if (graph.links.length === 0) return undefined;
	const all = readingOf(graph.links);
	const text = exactText(all.value, all.digits, measure);
	return graph.missing > 0 ? `At least ${text} moved` : `${text} moved`;
}

/** The largest link, as written: none of one link alone, or when the two largest read alike. */
function mostSaid(graph: Graph, measure: Measure): string | undefined {
	const top = topAsWritten(graph.links, (link) => link.value, measure.text);
	if (top === undefined) return undefined;
	return `Most: ${named(graph)(top)}, ${exactText(top.value, top.digits, measure)}`;
}

/**
 * The thing that received most over what it sent, and by how much, as that is written: none
 * when no thing gained, when two gained alike, or when a link has no value, since what is not
 * known might be what decides it. Other is what was left over, and is never named.
 */
function gainedSaid(graph: Graph, measure: Measure): string | undefined {
	if (graph.missing > 0) return undefined;
	const net = (thing: Graph["things"][number]) => thing.received.value - thing.sent.value;
	const top = topAsWritten(rankable(graph.things), net, measure.text);
	if (top === undefined || signAsWritten(net(top), measure.text) <= 0) return undefined;
	return `${top.label} gained most: ${measure.text(net(top))} more in than out`;
}

/** How much went from a thing to itself, which a chord does not draw. */
function stayedSaid(graph: Graph, measure: Measure): string | undefined {
	if (graph.stays.length === 0) return undefined;
	const all = readingOf(graph.stays);
	return `${exactText(all.value, all.digits, measure)} stayed where they were, not drawn`;
}

/** The summary's sentences of what is not drawn, by why: each link by its two things, then the things no link has. */
function unseenSaid(graph: Graph, measure: Measure): (string | undefined)[] {
	const why = (reason: NoMark) => graph.unseen.filter((one) => one.why === reason);
	const name = named(graph);
	const valued = (one: Unseen) =>
		one.value === undefined
			? name(one)
			: `${name(one)}, ${exactText(one.value.value, one.value.digits, measure)}`;
	return [
		whyListed("none", why("none"), name),
		whyListed("below", why("below"), valued),
		whyListed("zero", why("zero"), name),
		whyListed("paths", graph.unlinked, (node) => node.label),
	];
}

/**
 * The chord in words: what it is of, how many things (and how many had a piece of their own) and
 * links it was given; how much moved between things; the largest link; who gained most; how much
 * stayed, which is not drawn; and the links with no value, below zero, or of zero, each by the
 * names of its two things. A measure whose values do not add up has no whole to cut, and says so.
 */
export function describeChord(graph: Graph, at: Wording & { shown: number; adds: boolean }): string {
	const { measure } = at;
	const opening = [
		`Chord chart of ${measure.label}`,
		graph.things.length > 0 ? shownOf(graph.things.length, at.shown, "node") : undefined,
		counted(graph.given, "path"),
	];
	if (!at.adds) return summary(opening, [notWholeSaid("path")]);
	return summary(opening, [
		movedSaid(graph, measure),
		mostSaid(graph, measure),
		gainedSaid(graph, measure),
		stayedSaid(graph, measure),
		...unseenSaid(graph, measure),
	]);
}

/** What a chord's stops and table are said with. */
const toldOf = (at: ChordAt) => ({
	measure: at.rule.measure,
	words: at.rule.words,
	paints: at.paints,
	centre: at.layout.centre,
});

/** The table a chord is read as: from by to, each thing a row and a column, what stayed in it. */
export const tableFor = (at: ChordAt, given: Graph): Table =>
	tableOf({
		...toldOf(at),
		from: at.layout.pieces,
		to: at.layout.pieces,
		given,
		drawn: at.layout.graph,
		square: true,
	});

/** Every stop: each piece, clockwise, then each ribbon, from the top one down. */
export function stopsOf(at: ChordAt, table: Table): HoverStop[] {
	const told = toldOf(at);
	const { pieces, ribbons, names } = at.layout;
	const nameOf = new Map(names.map((name) => [name.key, name]));
	return [
		...pieces.map((piece) =>
			pieceStop(piece, {
				...told,
				// Along the piece, as its ribbons' ends lie: clockwise.
				ribbons: ribbons
					.filter((ribbon) => ribbon.from === piece || ribbon.to === piece)
					.toSorted((a, b) => endAt(a, piece) - endAt(b, piece)),
				name: nameOf.get(piece.key),
				says: ["sent", "received"],
			}),
		),
		...fromTop(ribbons).map((ribbon) =>
			ribbonStop(ribbon, { ...told, cell: table.cellOf(ribbon) }),
		),
	];
}

/** Where a ribbon's end at a piece starts, round the ring. */
const endAt = (ribbon: ChordAt["layout"]["ribbons"][number], piece: unknown) =>
	(ribbon.from === piece ? ribbon.source : ribbon.target).from;

/** What a pointer finds on a chord: read one thing at a time, its table from by to. */
export const hoverOf = (at: ChordAt, given: Graph): Hover => {
	const table = tableFor(at, given);
	return { snap: "nearest", isolate: true, stops: stopsOf(at, table), matrix: table.matrix };
};
