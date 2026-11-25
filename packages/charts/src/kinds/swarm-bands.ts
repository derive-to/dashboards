import { NOTE_LINE } from "../marks/notes";
import type { Box } from "../scene/types";

// How a swarm shares its plot's height between its rows: each row asks for its lane (the
// median's words, when they are written), its pile as tall as its dots heap up (never under the
// least), and the room before the next row; what is left over is shared out in proportion to
// what each asked, so a crowded row is tall and a sparse one is short, and every row holds its
// pile whole. Every row has a lane, or none does.

/**
 * The least a row's pile is: a few of the smallest dots. Swarm rows are taller than a bar's row
 * (`ROW` in `row-chart.ts`), since a pile is what they show: the kind's own.
 */
const LEAST_PILE = 14;
/** The room between one row's pile and the next row's lane, so two piles never touch. */
export const BETWEEN = 6;
/** The least a row is: its lane, its least pile, and the room under it. */
export const LEAST_ROW = NOTE_LINE + LEAST_PILE + BETWEEN;
/** The lane over a row's pile when the median's words are written in it. */
export const LANE = NOTE_LINE;

/** The height the rows share, from their top down, each row's lane, and the room after each row's pile. */
export type Room = { top: number; height: number; lane: number; between: number };

/** A row's place down: its box (its lane and its pile, not the room under it), and its pile's box. */
export type Band = { box: Box; pile: Box };

/** The height a row asks for: its lane, its pile (never under the least), and the room under it. */
const asked = (pile: number, room: Room) => room.lane + Math.max(LEAST_PILE, pile) + room.between;

/** How far a sum may pass the room and still be said to fit: float error only. */
const EPS = 1e-6;

/** Whether piles this tall all fit the room, each row asking what it needs. */
export const fitsRoom = (piles: readonly number[], room: Room) =>
	piles.reduce((sum, pile) => sum + asked(pile, room), 0) <= room.height + EPS;

/**
 * The tallest one of `rows` piles may be and the rows still fit the room (`fitsRoom`), with
 * every other row at its least: a pile taller than this cannot fit, so it need not be piled
 * further. A pixel over, so float error in a sum never stops a pile that fits.
 */
export const tallestPile = (rows: number, room: Room) =>
	room.height - rows * (room.lane + room.between) - (rows - 1) * LEAST_PILE + 1;

/**
 * Each row's box, top to bottom, in its order: as tall as it asks, and the room left over shared
 * in proportion to what each asks. Its pile's box lies under its lane, the full width across;
 * with no lane, its pile's box is the whole of its box.
 */
export function bandsOf(piles: readonly number[], room: Room, width: number): Band[] {
	const asks = piles.map((pile) => asked(pile, room));
	const total = asks.reduce((sum, ask) => sum + ask, 0);
	const share = total > 0 ? room.height / total : 0;
	let y = room.top;
	return asks.map((ask) => {
		const height = ask * share;
		const box = { x: 0, y, width, height: Math.max(0, height - room.between) };
		y += height;
		const top = Math.min(room.lane, box.height);
		return { box, pile: { ...box, y: box.y + top, height: box.height - top } };
	});
}
