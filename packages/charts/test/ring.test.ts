import { describe, expect, it } from "vitest";
import { runsOf } from "../laws/scene-data";
import { arcOutline, arcPath, pointOn, ribbonOutline, ribbonPath } from "../src/marks/ring";
import { outlineHolds } from "../src/scene/nearest";

// One case for each rule of a ring's two shapes: where a piece's path starts, turns and closes,
// that its curves keep to their circle, how a ribbon's edges run each way, and that the outline
// a pointer is found in holds the shape.

const CENTRE = { cx: 200, cy: 150 };
const QUARTER = { ...CENTRE, inner: 90, outer: 100, from: 0, to: Math.PI / 2 };

/** How far a point is from the centre. */
const far = (p: { x: number; y: number }) => Math.hypot(p.x - CENTRE.cx, p.y - CENTRE.cy);

/** A path's only run. */
function run(d: string) {
	const [one] = runsOf(d);
	if (one === undefined) throw new Error("Expected a path of one run.");
	return one;
}

/** A point as a path writes it: to a tenth of a pixel. */
const written = ([x, y]: readonly [number, number]) => ({
	x: Math.round(x * 10) / 10,
	y: Math.round(y * 10) / 10,
});

describe("a piece of a ring", () => {
	const d = arcPath(QUARTER);
	const { vertices, every, straight } = run(d);

	it("is one closed path of moves, curves and lines: the only commands the laws' reader reads", () => {
		expect(d).toMatch(/^M[^A-Za-z]+(?:C[^A-Za-z]+)+L[^A-Za-z]+(?:C[^A-Za-z]+)+Z$/u);
		expect(runsOf(d)).toHaveLength(1);
	});

	it("starts at twelve o'clock on its outer edge, turns clockwise, and comes back along its inner edge", () => {
		// The one straight piece after the move that starts the path.
		const turn = straight.indexOf(true, 1);
		expect(vertices[0]).toEqual({ x: 200, y: 50 });
		expect(vertices[turn - 1]).toEqual({ x: 300, y: 150 });
		expect(vertices[turn]).toEqual({ x: 290, y: 150 });
		expect(vertices.at(-1)).toEqual({ x: 200, y: 60 });
	});

	it("keeps every point it passes through on one of its two edges", () => {
		const off = vertices.filter((v) => Math.min(Math.abs(far(v) - 100), Math.abs(far(v) - 90)) > 0.1);
		expect(off).toEqual([]);
	});

	it("keeps every control point within a third of a pixel of its ring, so its box is the ring's", () => {
		expect(every.filter((p) => far(p) > 100.34 || far(p) < 89.9)).toEqual([]);
	});

	it("draws a whole turn as a whole ring", () => {
		const whole = run(arcPath({ ...QUARTER, to: 2 * Math.PI }));
		const quadrants = new Set(
			whole.vertices.map((v) => `${String(v.x >= CENTRE.cx)} ${String(v.y >= CENTRE.cy)}`),
		);
		expect(quadrants.size).toBe(4);
		expect(whole.vertices.at(-1)).toEqual({ x: 200, y: 60 });
	});

	it("has an outline that holds its middle and not the ring's centre", () => {
		const outline = arcOutline(QUARTER);
		const [x, y] = pointOn(CENTRE, 95, Math.PI / 4);
		expect(outlineHolds(outline, x, y)).toBe(true);
		expect(outlineHolds(outline, CENTRE.cx, CENTRE.cy)).toBe(false);
	});
});

describe("a ribbon between two ends of one ring", () => {
	const source = { ...CENTRE, radius: 90, from: 0.2, to: 0.5 };
	const target = { ...CENTRE, radius: 86, from: 3, to: 3.3 };
	const d = ribbonPath(source, target);
	const { vertices, every } = run(d);

	it("is one closed path of curves that passes through its four corners in turn", () => {
		expect(d).toMatch(/^M[^A-Za-z]+(?:C[^A-Za-z]+)+Z$/u);
		const corners = [
			pointOn(source, 90, 0.2),
			pointOn(source, 90, 0.5),
			pointOn(target, 86, 3),
			pointOn(target, 86, 3.3),
		].map((corner) => written(corner));
		const at = corners.map((corner) =>
			vertices.findIndex((v) => v.x === corner.x && v.y === corner.y),
		);
		expect(at.every((i) => i >= 0)).toBe(true);
		expect(at).toEqual(at.toSorted((a, b) => a - b));
		expect(vertices.at(-1)).toEqual(corners[0]);
	});

	it("bends each edge toward the ring's centre: no point it names lies outside the ring", () => {
		expect(every.filter((p) => far(p) > 90.34)).toEqual([]);
	});

	it("has an outline that holds the middle of each end and the middle of its run", () => {
		const outline = ribbonOutline(source, target);
		// A curve bent through the centre is, halfway along, a quarter of the way out to each end.
		const [ax, ay] = pointOn(source, 90, 0.35);
		const [bx, by] = pointOn(target, 86, 3.15);
		const halfway = [(ax + bx + 2 * CENTRE.cx) / 4, (ay + by + 2 * CENTRE.cy) / 4] as const;
		const inside = [pointOn(source, 88, 0.35), pointOn(target, 84, 3.15), halfway];
		expect(inside.map(([x, y]) => outlineHolds(outline, x, y))).toEqual([true, true, true]);
		expect(outlineHolds(outline, ...pointOn(CENTRE, 60, 4.7))).toBe(false);
	});
});

describe("a ribbon across the gap between two rings", () => {
	// Two rings side by side: an end on the left ring's inside, and one level with it on the right's.
	const left = { cx: 100, cy: 150, radius: 80, from: (3 * Math.PI) / 2 - 0.2, to: (3 * Math.PI) / 2 };
	const right = { cx: 300, cy: 150, radius: 80, from: Math.PI / 2, to: Math.PI / 2 + 0.2 };
	const { vertices, every } = run(ribbonPath(left, right, "across"));

	it("runs level from an end to one level with it: its upper edge is a straight line", () => {
		const [top0] = [written(pointOn(left, 80, left.to))];
		const top1 = written(pointOn(right, 80, right.from));
		expect(top0.y).toBe(top1.y);
		const between = every.filter((p) => p.x > top0.x && p.x < top1.x && p.y <= top0.y + 0.05);
		expect(between.length).toBeGreaterThan(0);
		expect(between.filter((p) => Math.abs(p.y - top0.y) > 0.05)).toEqual([]);
	});

	it("passes through its four corners, and holds its own middle", () => {
		const corners = [
			pointOn(left, 80, left.from),
			pointOn(left, 80, left.to),
			pointOn(right, 80, right.from),
			pointOn(right, 80, right.to),
		].map((corner) => written(corner));
		expect(
			corners.map((corner) => vertices.some((v) => v.x === corner.x && v.y === corner.y)),
		).toEqual([true, true, true, true]);
		expect(outlineHolds(ribbonOutline(left, right, "across"), 200, 158)).toBe(true);
	});
});
