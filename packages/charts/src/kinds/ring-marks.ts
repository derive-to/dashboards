import { arcPath, ribbonPath } from "../marks/ring";
import { pathRound } from "../scene/markup";
import type { Fill, Paint, SceneNode } from "../scene/types";
import { isolated } from "../text/bidi";
import { LINE, MARK, MUTED, OTHER, PALETTE, paintsOf, SURFACE, seriesPaint, TEXT } from "../theme";
import { bySize, type Piece, type Ribbon, type Thing } from "./ring-graph";
import type { Named } from "./ring-names";

// What a chord and a loom are both drawn with: the colour each thing wears, a piece of the ring
// for each, a ribbon for each link, and the names beside the ring. The largest things take the
// palette's places and the rest are the quiet grey, each still a piece and a name of its own. A
// ribbon is its colour at two thirds strength, so one that crosses under another still shows,
// with a hairline of the surface round it that parts it from what it lies over. A thing's colour
// is on its piece and its ribbons only: its name is ink, the amount with it grey.

/** How strong a ribbon's colour is: two thirds, so what it crosses shows through it. */
const RIBBON = 2 / 3;

/** Each thing's colour, by its key. */
export type Painted = { paints: ReadonlyMap<string, Paint> };

/** A thing's colour: the one worked out for it, else the quiet grey (an Other the chart made). */
export const colorOf = (thing: { key: string }, at: Painted): Paint =>
	at.paints.get(thing.key) ?? OTHER;

/** Whether a thing waits for a colour by its size: it is not Other, and brings no colour or place of its own. */
const waits = (thing: Thing) =>
	!thing.other && thing.tint.color === undefined && thing.tint.slot === undefined;

/**
 * Each thing's colour. What a thing brings wins: its own colour, the grey of Other, the place
 * its slot names. The rest take the places left, largest first by `size`, going round the
 * palette from `start`; past the palette's six they are grey, as is a thing of no size (a loom's
 * receiver that sends nothing).
 */
export function ringPaints(
	things: readonly Thing[],
	at: { start: number; size: (thing: Thing) => number },
): Map<string, Paint> {
	const brought = paintsOf(
		things.map((thing) => ({ ...thing.tint, other: thing.other })),
		OTHER,
	);
	const taken = new Set(brought.filter((_paint, i) => things[i]?.tint.slot !== undefined));
	const free = Array.from({ length: PALETTE }, (_v, i) => seriesPaint(at.start + i)).filter(
		(paint) => !taken.has(paint),
	);
	const waiting = bySize(
		things.filter((thing) => waits(thing) && at.size(thing) > 0),
		at.size,
	);
	const given = new Map(waiting.map((thing, i) => [thing.key, free[i] ?? OTHER]));
	return new Map(
		things.map((thing, i) => [thing.key, given.get(thing.key) ?? brought[i] ?? OTHER]),
	);
}

/** Every piece of the ring, in its thing's colour. */
export const pieceNodes = (pieces: readonly Piece[], at: Painted): SceneNode[] =>
	pieces.map((piece) => ({
		kind: "path",
		part: "bar",
		key: piece.key,
		d: arcPath(piece.arc),
		fill: colorOf(piece.thing, at),
	}));

/** How wide a ribbon is where it is narrowest of its two ends, along them. */
const narrowest = ({ source, target }: Ribbon) =>
	Math.min((source.to - source.from) * source.radius, (target.to - target.from) * target.radius);

/**
 * Every ribbon, in the order given: a hairline of the surface round it, then its fill. The line
 * is drawn under the fill, half of it outside the ribbon's edge, and is never wider than the
 * ribbon: a thread of a ribbon keeps its colour instead of reading as a line of the surface.
 */
export const ribbonNodes = (
	ribbons: readonly Ribbon[],
	fill: (ribbon: Ribbon) => Fill,
): SceneNode[] =>
	ribbons.flatMap((ribbon): SceneNode[] => {
		const d = ribbonPath(ribbon.source, ribbon.target);
		const key = ribbon.link.key;
		const hair = Math.min(2 * MARK.hair, narrowest(ribbon));
		return [
			{ kind: "path", part: "edge", key, d, stroke: SURFACE, strokeWidth: hair },
			{ kind: "path", part: "link", key, d, fill: fill(ribbon), opacity: RIBBON },
		];
	});

/** A name's words on its line: the name alone, or set apart from the quieter amount after it. */
function lineOf(named: Named) {
	const { name, beside } = named;
	const full = name.full === undefined ? {} : { full: name.full };
	if (beside === undefined) return { text: name.text, ...full };
	const runs = [{ text: isolated(name.text) }, { text: beside, fill: MUTED }];
	const whole = name.full === undefined ? {} : { full: `${isolated(name.full)}${beside}` };
	return { text: runs.map((run) => run.text).join(""), runs, ...whole };
}

/** One name beside the ring: its leader, its name, and the quieter line under it. A name that writes nothing has no leader. */
function nameOf(named: Named): SceneNode[] {
	if (named.name.text === "" && named.under === undefined) return [];
	const set = {
		kind: "text" as const,
		key: named.key,
		x: named.x,
		anchor: named.side === "right" ? ("start" as const) : ("end" as const),
		baseline: "middle" as const,
	};
	const leader = named.leader
		.map(([x, y], i) => `${i === 0 ? "M" : "L"}${pathRound(x)},${pathRound(y)}`)
		.join("");
	return [
		{
			kind: "path",
			part: "leader",
			key: named.key,
			d: leader,
			stroke: MUTED,
			strokeWidth: MARK.hair,
		},
		{ ...set, part: "name", y: named.y, ...lineOf(named), ...TEXT.name },
		...(named.second === undefined
			? []
			: [
					{
						...set,
						part: "name" as const,
						y: named.y + LINE.pair,
						text: named.second,
						...TEXT.name,
					},
				]),
		...(named.under === undefined
			? []
			: [
					{
						...set,
						part: "value" as const,
						y: named.y + (named.second === undefined ? 0 : LINE.pair) + (LINE.pair + LINE.tick) / 2,
						text: named.under,
						...TEXT.tick,
					},
				]),
	];
}

/** Every name beside the ring, with its leader. */
export const nameNodes = (names: readonly Named[]): SceneNode[] =>
	names.flatMap((named) => nameOf(named));
