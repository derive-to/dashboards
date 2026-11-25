import { addUp } from "../data/sum";
import type { Box } from "../scene/types";

// The squarified layout of a treemap, as a small pure function: areas in the order given (the
// largest first) are laid in strips along the shorter side of the room that is left, and a
// strip takes another area only while that brings its worst cell nearer square. So cells come
// out as near square as the order allows, the largest at the top left, and every cell's area is
// its weight's share of the box. The boxes tile the box exactly: the last cell of a strip and
// the last strip take what is left, so no sliver is lost to rounding. It is written here, not
// taken from d3-hierarchy, as the package depends only on d3-array and d3-shape and the layout
// is small.

/** How far from square a strip's worst cell is, laid along a side: 1 is square, more is longer. */
function worst(strip: { sum: number; least: number; most: number }, side: number): number {
	const { sum, least, most } = strip;
	const across = side * side;
	return Math.max((across * most) / (sum * sum), (sum * sum) / (across * least));
}

/** Where the strip that starts at `start` ends: past every area that brought its worst cell nearer square. */
function stripEnd(areas: readonly number[], start: number, side: number): number {
	const first = areas[start] ?? 0;
	let strip = { sum: first, least: first, most: first };
	let ratio = worst(strip, side);
	let end = start + 1;
	for (; end < areas.length; end++) {
		const area = areas[end] ?? 0;
		const next = {
			sum: strip.sum + area,
			least: Math.min(strip.least, area),
			most: Math.max(strip.most, area),
		};
		const nextRatio = worst(next, side);
		if (nextRatio > ratio) break;
		strip = next;
		ratio = nextRatio;
	}
	return end;
}

/**
 * One strip laid along the shorter side of what is left, its cells one after another: a column
 * at the left of a wide room, a row at the top of a tall one. The last strip takes all that is
 * left, and the last cell of each strip the rest of its length.
 */
function laid(areas: readonly number[], rest: Box, last: boolean): { cells: Box[]; rest: Box } {
	const sum = addUp(areas);
	const column = rest.width >= rest.height;
	const side = column ? rest.height : rest.width;
	const room = column ? rest.width : rest.height;
	const thick = last || side <= 0 ? room : Math.min(room, sum / side);
	let along = 0;
	const cells = areas.map((area, i) => {
		const length = i === areas.length - 1 ? side - along : thick > 0 ? area / thick : 0;
		const start = along;
		along += length;
		const cell = Math.max(0, length);
		return column
			? { x: rest.x, y: rest.y + start, width: thick, height: cell }
			: { x: rest.x + start, y: rest.y, width: cell, height: thick };
	});
	const left = Math.max(0, room - thick);
	return {
		cells,
		rest: column
			? { x: rest.x + thick, y: rest.y, width: left, height: rest.height }
			: { x: rest.x, y: rest.y + thick, width: rest.width, height: left },
	};
}

/**
 * The boxes of a squarified treemap of some weights in a box, one for each weight in the order
 * given: each box's area is its weight's share of the box's. The weights are read as shares of
 * their sum, so none need be scaled first; a weight of nothing gets a box of no area.
 */
export function squarify(weights: readonly number[], box: Box): Box[] {
	const total = addUp(weights);
	const scale = total > 0 ? (box.width * box.height) / total : 0;
	const areas = weights.map((weight) => weight * scale);
	const boxes: Box[] = [];
	let rest = box;
	let start = 0;
	while (start < areas.length) {
		const side = Math.min(rest.width, rest.height);
		const end = stripEnd(areas, start, side);
		const strip = laid(areas.slice(start, end), rest, end === areas.length);
		boxes.push(...strip.cells);
		rest = strip.rest;
		start = end;
	}
	return boxes;
}
