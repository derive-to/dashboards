import { exactText, readingOf } from "../data/digits";
import { topAsWritten } from "../data/format";
import type { Measure } from "../data/types";
import { counted, notWholeSaid, shownOf, summary } from "../describe";
import type { Hover, HoverStop } from "../scene/types";
import type { LoomAt } from "./loom-marks";
import type { Graph, Piece, Ribbon } from "./ring-graph";
import { largestSaid, unseenSaid } from "./ring-said";
import { pieceStop, ribbonStop, type Says, type Table, tableOf } from "./ring-stops";

// What a loom says: the summary for a reader who cannot see it, what a pointer finds on a piece
// of either side or on a ribbon, and the table a screen reader reads, from by to. The summary
// speaks of everything given, from the same numbers as the picture, whatever had room: how much
// went in all, the largest link, the largest of those that went from one thing to another where
// that is not the largest, and every link with nothing to draw, by name and why.

/** What a loom's words are written with: its measure and the words over its two sides. */
export type Wording = {
	measure: Measure;
	fromLabel?: string | undefined;
	toLabel?: string | undefined;
};

/** How much went in all, as a reader adds it up: at least that, when a link has no value. */
function allSaid(graph: Graph, measure: Measure): string | undefined {
	if (graph.links.length === 0) return undefined;
	const all = readingOf(graph.links);
	const text = exactText(all.value, all.digits, measure);
	return graph.missing > 0 ? `At least ${text} in all` : `${text} in all`;
}

/** The largest link from one thing to another, unless the largest of all is one. */
function movedSaid(graph: Graph, measure: Measure): string | undefined {
	const top = topAsWritten(graph.links, (link) => link.value, measure.text);
	if (top !== undefined && top.from !== top.to) return undefined;
	const moved = graph.links.filter((link) => link.from !== link.to);
	return largestSaid(graph, { links: moved, measure, word: "Most that moved" });
}

/** The two sides' words together, where the host gives both: "Last year to This year". */
const sidesSaid = (at: Wording) =>
	at.fromLabel === undefined || at.toLabel === undefined
		? undefined
		: `${at.fromLabel} to ${at.toLabel}`;

/**
 * The loom in words: what it is of, its two sides, how many things (and how many had pieces of
 * their own) and links it was given; how much went in all; the largest link, and the largest
 * that moved; and the links with no value, below zero, or of zero, each by the names of its two
 * things. A measure whose values do not add up has no whole to cut, and says so.
 */
export function describeLoom(graph: Graph, at: Wording & { shown: number; adds: boolean }): string {
	const { measure } = at;
	const opening = [
		`Loom chart of ${measure.label}`,
		sidesSaid(at),
		graph.things.length > 0 ? shownOf(graph.things.length, at.shown, "node") : undefined,
		counted(graph.given, "path"),
	];
	if (!at.adds) return summary(opening, [notWholeSaid("path")]);
	return summary(opening, [
		allSaid(graph, measure),
		largestSaid(graph, { links: graph.links, measure, word: "Most" }),
		movedSaid(graph, measure),
		...unseenSaid(graph, measure),
	]);
}

/** What a loom's stops and table are said with; its middle is halfway between its halves'. */
const toldOf = (at: LoomAt) => {
	const [[lx, y], [rx]] = at.layout.centres;
	return {
		measure: at.rule.measure,
		words: at.rule.words,
		paints: at.paints,
		centre: [(lx + rx) / 2, y] as const,
	};
};

/** Where a ribbon's end at a piece stands down its side: how far from the side's top. */
const downAt = (ribbon: Ribbon, piece: Piece) =>
	ribbon.from === piece ? -ribbon.source.to : ribbon.target.from;

/** A piece's stop: all it sent (on the left) or received (on the right), and each link at it, top first. */
function sideStops(pieces: readonly Piece[], at: LoomAt, side: Says): HoverStop[] {
	const told = toldOf(at);
	const { ribbons, names } = at.layout;
	const nameOf = new Map(names.map((name) => [name.key, name]));
	const note = side === "sent" ? at.rule.fromLabel : at.rule.toLabel;
	return pieces.map((piece) =>
		pieceStop(piece, {
			...told,
			ribbons: ribbons
				.filter((ribbon) => (side === "sent" ? ribbon.from : ribbon.to) === piece)
				.toSorted((a, b) => downAt(a, piece) - downAt(b, piece)),
			name: nameOf.get(piece.key),
			says: [side],
			...(note === undefined ? {} : { note }),
		}),
	);
}

/** The table a loom is read as: from by to, the senders down its side and the receivers across. */
export const tableFor = (at: LoomAt, given: Graph): Table =>
	tableOf({
		...toldOf(at),
		from: at.layout.left,
		to: at.layout.right,
		given,
		drawn: at.layout.graph,
		square: false,
		down: at.rule.fromLabel,
		across: at.rule.toLabel,
	});

/**
 * Every stop: each piece of the left half, top first, then of the right, then each ribbon in the
 * order it is drawn, largest first: where ribbons cross, a pointer finds the last drawn, the one
 * on top.
 */
export function stopsOf(at: LoomAt, table: Table): HoverStop[] {
	const told = toldOf(at);
	return [
		...sideStops(at.layout.left, at, "sent"),
		...sideStops(at.layout.right, at, "received"),
		...at.layout.ribbons.map((ribbon) =>
			ribbonStop(ribbon, { ...told, cell: table.cellOf(ribbon) }),
		),
	];
}

/** What a pointer finds on a loom: read one thing at a time, its table from by to. */
export const hoverOf = (at: LoomAt, given: Graph): Hover => {
	const table = tableFor(at, given);
	return { snap: "nearest", isolate: true, stops: stopsOf(at, table), matrix: table.matrix };
};
