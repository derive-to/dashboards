import { type Circle, firstFree } from "../layout/boxes";
import type { Box } from "../scene/types";

// Where a name goes when its dot is buried in a pile, with no free spot beside it: over the pile
// or under it, at the dot's place across, its text centred on the dot or set from it, and a
// thin leader straight up or down from the dot to the name. The name is clear of every dot and
// every word, and so is its leader of every word. The first spot that is, in a fixed order, is
// taken: over before under, centred before set to either side.

/** A name set over or under its pile: its box, where its text is set, and its leader's ends. */
export type Lifted = {
	box: Box;
	x: number;
	anchor: "start" | "middle" | "end";
	leader: { y1: number; y2: number };
};

/** Room between a leader's end and the dot or the name it ties, so it touches neither. */
const CLEAR = 2;
/** How far a name set to one side of its dot starts past it: its leader then runs near its first letter. */
const INSET = 6;

/** The edge of the dots under a stretch across: the top of the highest, or the bottom of the lowest. */
function edgeOver(
	dots: readonly Circle[],
	from: number,
	to: number,
	up: boolean,
): number | undefined {
	const under = dots.filter((d) => d.x + d.r > from && d.x - d.r < to);
	if (under.length === 0) return undefined;
	return up ? Math.min(...under.map((d) => d.y - d.r)) : Math.max(...under.map((d) => d.y + d.r));
}

/** Whether two boxes share any area. */
const crosses = (a: Box, b: Box) =>
	a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The spots a name of a size may take over or under a dot, in the order tried. */
function spotsOf(dot: Circle, size: { width: number; height: number }, dots: readonly Circle[]) {
	const sets = [
		{ left: dot.x - size.width / 2, x: dot.x, anchor: "middle" as const },
		{ left: dot.x - INSET, x: dot.x - INSET, anchor: "start" as const },
		{ left: dot.x + INSET - size.width, x: dot.x + INSET, anchor: "end" as const },
	];
	return [true, false].flatMap((up) =>
		sets.flatMap((set): Lifted[] => {
			const edge = edgeOver(dots, set.left, set.left + size.width, up) ?? dot.y;
			const y = up ? edge - CLEAR - size.height : edge + CLEAR;
			const box = { x: set.left, y, width: size.width, height: size.height };
			const near = up ? dot.y - dot.r - CLEAR : dot.y + dot.r + CLEAR;
			const far = up ? y + size.height : y;
			return [{ box, x: set.x, anchor: set.anchor, leader: { y1: near, y2: far } }];
		}),
	);
}

/**
 * The first spot over or under the pile where a dot's name, and the leader to it, are clear of
 * every dot (the name) and every box taken (both), inside the bounds; nothing when none is.
 */
export function lifted(
	dot: Circle,
	size: { width: number; height: number },
	room: { bounds: Box; taken: readonly Box[]; dots: readonly Circle[] },
): Lifted | undefined {
	const spots = spotsOf(dot, size, room.dots).filter((spot) => {
		const top = Math.min(spot.leader.y1, spot.leader.y2);
		const line = {
			x: dot.x - 0.5,
			y: top,
			width: 1,
			height: Math.abs(spot.leader.y2 - spot.leader.y1),
		};
		return !room.taken.some((box) => crosses(line, box));
	});
	return firstFree(spots, (spot) => spot.box, room);
}
