import type { Env, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { dot, dotReach } from "../marks/dot";
import { spanTicks } from "../scale/linear";
import { sizedRadii } from "../scale/sized";
import type { Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { TEXT } from "../theme";

// The key to a sized swarm's dots, in the line of small words under its axis: two dots each
// drawn at the size of a round value, the value written after each, then the size's measure:
// "● $4K ● $14K MRR". A dot in the key is no taller than that line, so its values are round
// ones whose dots fit it: from the least a dot shows apart from the smallest dots to the most
// the line holds; a reader holds a larger dot of the chart against them. With no two such values
// a reader can tell apart, the key is its words alone: "Dot area: MRR". When some dot is hollow,
// a point with no size or with one below zero, the key draws a ring and says what it stands for
// ("○ no MRR", "○ MRR below zero"), or says it in words where its marks find no room ("Dot area:
// MRR · Ring: no MRR"). With no room for both, the ring keeps its words and the dots' go: a
// sized dot reads as sized, a ring without its words reads as nothing.

/** How a sized swarm's dots are scaled: the least radius, the largest, and the size the largest stands for, the largest given. */
export type Sizing = { least: number; top: number; largest: number };

/** The values a key's two dots stand for. */
type KeyValues = { small: number; large: number };

/** The most radius a dot of the key takes: as tall as the line of small words, its ring inside it. */
const KEY_MOST = 6;
/** How much wider the key's larger dot is than its smaller, at least, so the two are told apart. */
const APART = 2;
/**
 * The room after a dot of the key before its value, after the first value before the next dot,
 * and after the last before the size's name, which it reads with: "$14K MRR".
 */
const GAP = { value: 4, next: 10, name: 4 } as const;
/** How far below the top of the line's words the key's dots sit: the middle of their small letters. */
const MIDDLE = TEXT.tick.size * 0.4;

/** How many round values the span of the key's values is cut into, at most about, to find its two. */
const ROUNDS = 5;

/**
 * The two values a sized swarm's key shows, by the scale its dots are drawn on: round values,
 * as an axis's ticks are, between the least size whose dot is larger than the least radius (and
 * no less than the smallest size given) and the most whose dot the key's line holds; the first
 * and the last of them. None when there are not two, or their dots would not be told apart.
 */
function keyValues(sizing: Sizing, smallest: number): KeyValues | undefined {
	const { least, top, largest } = sizing;
	const radius = sizedRadii(largest, { least, most: top });
	const low = Math.max(largest * (least / top) ** 2, smallest);
	const high = largest * Math.min(1, (KEY_MOST / top) ** 2);
	const rounds = low > 0 && high > low ? spanTicks(low, high, ROUNDS) : [];
	const [small] = rounds;
	const large = rounds.at(-1);
	if (small === undefined || large === undefined) return undefined;
	return radius(large) - radius(small) >= APART ? { small, large } : undefined;
}

/** The ring a key draws for a hollow dot: as wide as the chart's, where the line holds it, in the key's colour. */
type Ring = { r: number; paint: Paint };

/** Why some dots are hollow: a point with no size, one with a size below zero, or both. */
export type Hollow = { none: boolean; below: boolean };

/**
 * The key to a swarm's sizes, when its dots show them: the size's name, its two dots when two
 * values can be told apart in the line, and its ring when some dot is hollow, with why.
 */
export type SizeKey = {
	name: string;
	dots: KeyAt | undefined;
	ring: (Ring & Hollow) | undefined;
};

/** A sized swarm's key: the least size above zero among its dots sets where its values start. */
export function sizeKey(
	drawn: { sizing: Sizing | undefined; sizes: readonly number[]; hollow: Hollow },
	at: { size: Measure | undefined; paint: Paint; env: Env },
): SizeKey | undefined {
	const { sizing } = drawn;
	if (sizing === undefined || at.size === undefined) return undefined;
	const smallest = drawn.sizes.reduce(
		(least, size) => (size > 0 ? Math.min(least, size) : least),
		Number.POSITIVE_INFINITY,
	);
	const values = keyValues(sizing, smallest);
	const dots =
		values === undefined
			? undefined
			: { values, sizing, size: at.size, paint: at.paint, env: at.env };
	// A hollow dot is drawn halfway between the least and the largest radius.
	const { hollow } = drawn;
	const ring =
		hollow.none || hollow.below
			? { r: Math.min((sizing.least + sizing.top) / 2, KEY_MOST), paint: at.paint, ...hollow }
			: undefined;
	return { name: at.size.label, dots, ring };
}

/** What a key's ring stands for, after its mark: "no MRR", "MRR below zero", or both. */
const ringSaid = (ring: Hollow, at: { name: string; words: AllWords }) =>
	[
		ring.none ? at.words.noSize(at.name) : undefined,
		ring.below ? at.words.sizeBelow(at.name) : undefined,
	]
		.filter((said) => said !== undefined)
		.join(", ");

/** The same in words alone, with no mark: "Ring: no MRR", "Ring: MRR below zero", or both. */
function ringWords(ring: Hollow, at: { name: string; words: AllWords }): string {
	const { name, words } = at;
	if (!ring.none) return words.ringSizeBelow(name);
	const below = ring.below ? `, ${words.sizeBelow(name)}` : "";
	return `${words.ringNoSize(name)}${below}`;
}

/** A piece of the line under a swarm's axis, left to right: the key's two dots and their values, its ring, or words. */
export type Piece = { dots: KeyAt } | { ring: Ring } | { words: string };

/**
 * The ways a key is said, longest first: its dots before the size's name ("● $4K ● $14K MRR"),
 * else that name in words ("Dot area: MRR"); then, when a dot is hollow, a ring before what it
 * stands for ("○ no MRR"). Else all of it in words: "Dot area: MRR · Ring: no MRR". Else the
 * ring and its words alone: what the ring means is said nowhere else on the picture, while a
 * sized dot reads as sized without its key.
 */
export function keyWays(key: SizeKey, words: AllWords): Piece[][] {
	const told = { name: key.name, words };
	const sized: Piece[] =
		key.dots === undefined
			? [{ words: words.dotArea(key.name) }]
			: [{ dots: key.dots }, { words: key.name }];
	const { ring } = key;
	if (ring === undefined)
		return sized.length === 1 ? [sized] : [sized, [{ words: words.dotArea(key.name) }]];
	const ringed: Piece[] = [{ ring }, { words: ringSaid(ring, told) }];
	const plain = `${words.dotArea(key.name)} · ${ringWords(ring, told)}`;
	return [[...sized, ...ringed], [{ words: plain }], ringed];
}

/** How wide a piece is, with the room after it before the next. */
function pieceWidth(piece: Piece, env: Env): number {
	if ("dots" in piece) return keyWidth(piece.dots);
	if ("ring" in piece) return 2 * dotReach(piece.ring.r, true) + GAP.value;
	return env.measure(piece.words, TEXT.tick) + GAP.next;
}

/** How wide the pieces of a line are, from the first to the end of the last. */
export const lineWidth = (pieces: readonly Piece[], env: Env) =>
	pieces.reduce((width, piece) => width + pieceWidth(piece, env), 0) -
	("words" in (pieces.at(-1) ?? {}) ? GAP.next : 0);

/** A piece's marks at `x` on a line whose words hang from `y`; words cut to `room`. */
function pieceNodes(
	piece: Piece,
	at: { x: number; y: number; room: number; env: Env },
): SceneNode[] {
	const { x, y, env } = at;
	if ("dots" in piece) return keyNodes({ ...piece.dots, x, y });
	if ("ring" in piece) {
		const { r, paint } = piece.ring;
		const reach = dotReach(r, true);
		return [dot({ x: x + reach, y: y + MIDDLE, r, color: paint, hollow: true, part: "legend" })];
	}
	const words = fitted(piece.words, at.room, TEXT.tick, env.measure);
	return [
		{
			kind: "text",
			x,
			y,
			...TEXT.tick,
			baseline: "hanging",
			anchor: "start",
			part: "more",
			...words,
		},
	];
}

/** The pieces laid along the line from `x`, the words of each cut to the room left at it. */
export function lineNodes(
	pieces: readonly Piece[],
	at: { x: number; y: number; room: number; env: Env },
): SceneNode[] {
	let x = at.x;
	return pieces.flatMap((piece) => {
		const nodes = pieceNodes(piece, { ...at, x, room: at.room - (x - at.x) });
		x += pieceWidth(piece, at.env);
		return nodes;
	});
}

/** What a key is drawn with: its values, its scale, the size's measure, its dots' colour and where its line starts. */
type KeyAt = {
	values: KeyValues;
	sizing: Sizing;
	size: Measure;
	paint: Paint;
	env: Env;
};

/** Where each of a key's dots and its value lie from the key's left, and where the size's name starts. */
function placesOf(at: KeyAt) {
	const { values, sizing, size, env } = at;
	const radius = sizedRadii(sizing.largest, { least: sizing.least, most: sizing.top });
	let x = 0;
	const places = [values.small, values.large].map((value, i) => {
		const r = radius(value);
		const reach = dotReach(r);
		const text = size.tick(value);
		const place = { x, r, reach, text };
		x += 2 * reach + GAP.value + env.measure(text, TEXT.tick) + (i === 0 ? GAP.next : GAP.name);
		return place;
	});
	return { places, width: x };
}

/** How wide a key's two dots and their values are, up to where the size's name starts. */
const keyWidth = (at: KeyAt): number => placesOf(at).width;

/** A key's two dots and their values, its line's words at `y` from `x`. */
const keyNodes = (at: KeyAt & { x: number; y: number }): SceneNode[] =>
	placesOf(at).places.flatMap(({ x, r, reach, text }): SceneNode[] => [
		dot({ x: at.x + x + reach, y: at.y + MIDDLE, r, color: at.paint, part: "legend" }),
		{
			kind: "text",
			part: "legend",
			x: at.x + x + 2 * reach + GAP.value,
			y: at.y,
			text,
			...TEXT.tick,
			baseline: "hanging",
		},
	]);
