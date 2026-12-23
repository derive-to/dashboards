import { describe, expect, it } from "vitest";
import { type Drag, dragged, heldRows, rowStarts, type Steps } from "../src/arrange-steps";

// A dashboard's rows are as tall as their tiles, read or edited, so a drag is measured against
// the rows as they are drawn and never against one height for all of them.

/** Grids of rows as drawn: all alike, a short row of numbers over taller ones, and one long table. */
const HEIGHTS: readonly (readonly number[])[] = [
	[72, 72, 72, 72, 72, 72],
	[119, 84, 84, 84, 84, 300],
	[60, 60, 410, 90, 90, 90, 452],
];
const GAP = 1;

/** Where each row starts, and where one after the last would. */
const startsOf = (heights: readonly number[]): number[] => {
	const starts = [0];
	for (const height of heights) starts.push((starts.at(-1) ?? 0) + height + GAP);
	return starts;
};

const drag = (over: Partial<Drag>): Drag => ({
	mode: "move",
	x0: 0,
	y0: 0,
	start: { widget: "a", x: 0, y: 0, w: 4, h: 2 },
	step: { x: 100, starts: [0], y: 72, gap: 0 },
	cell: null,
	last: { clientX: 0, clientY: 0 },
	least: { w: 1, h: 1 },
	boxes: [],
	...over,
});

/** How far down a row starts; the top where it is not drawn. */
const at = (starts: readonly number[], row: number) => starts[row] ?? 0;

const down = (d: Drag, by: number) => dragged(d, { clientX: 0, clientY: by });
const rowsOf = (heights: readonly number[]) => heights.map((_, row) => row);

describe("law: a dragged tile lands on the row its top is nearest, whatever the rows' heights", () => {
	it.each(HEIGHTS)("rows of %s…", (...heights) => {
		const starts = startsOf(heights);
		const step: Steps = { x: 100, starts, y: 85, gap: GAP };
		for (const from of rowsOf(heights))
			for (const to of rowsOf(heights)) {
				const start = { widget: "a", x: 0, y: from, w: 4, h: 1 };
				const by = at(starts, to) - at(starts, from);
				// On the row's start exactly, and a little either side of it.
				for (const off of [0, -9, 9]) expect(down(drag({ start, step }), by + off).y).toBe(to);
			}
	});
});

describe("law: a dragged corner ends the tile on the row whose end it is nearest", () => {
	it.each(HEIGHTS)("rows of %s…", (...heights) => {
		const starts = startsOf(heights);
		const step: Steps = { x: 100, starts, y: 85, gap: GAP };
		const start = { widget: "a", x: 0, y: 0, w: 4, h: 1 };
		for (const rows of rowsOf(heights).map((row) => row + 1)) {
			const by = at(starts, rows) - at(starts, 1);
			for (const off of [0, -9, 9])
				expect(down(drag({ mode: "resize", start, step }), by + off).h).toBe(rows);
		}
	});
});

describe("law: past the last row drawn, a row is a row of the dragged tile's own", () => {
	it("in a move and in a resize", () => {
		const starts = startsOf([119, 84, 84]);
		const step: Steps = { x: 100, starts, y: 150, gap: GAP };
		const start = { widget: "a", x: 0, y: 1, w: 4, h: 2 };
		for (const more of [1, 2, 5]) {
			expect(down(drag({ mode: "resize", start, step }), more * 150).h).toBe(2 + more);
			expect(down(drag({ start, step }), at(starts, 3) - at(starts, 1) + more * 150).y).toBe(
				3 + more,
			);
		}
	});
});

describe("law: on a page that is not laid out, every row is one height", () => {
	it("a drag lands as many rows away as it went, and never above the first", () => {
		const start = { widget: "a", x: 0, y: 2, w: 4, h: 2 };
		for (let by = -400; by <= 400; by += 7) {
			const rows = Math.round(by / 72);
			expect(down(drag({ start }), by).y).toBe(Math.max(0, 2 + rows));
			expect(down(drag({ mode: "resize", start }), by).h).toBe(Math.max(1, 2 + rows));
		}
	});
});

describe("law: the rows a drag holds are the rows as drawn", () => {
	it.each(HEIGHTS)("rows of %s…", (...heights) => {
		const step: Steps = { x: 100, starts: startsOf(heights), y: 85, gap: GAP };
		expect(heldRows(step)).toEqual({
			rows: heights.map((height) => `${String(height)}px`).join(" "),
			more: "84px",
		});
	});

	it("holds none on a page that is not laid out", () => {
		expect(heldRows({ x: 100, starts: [0], y: 72, gap: 0 })).toEqual({ rows: "", more: "72px" });
	});
});

describe("where rows start, from where tiles were seen to start and end", () => {
	it("is each row a tile starts or ends on, and evenly between them the rows none does", () => {
		const seen = [
			{ row: 0, at: 0 },
			{ row: 2, at: 240 },
			{ row: 2, at: 240 },
			{ row: 6, at: 640 },
		];
		expect(rowStarts(seen)).toEqual([0, 120, 240, 340, 440, 540, 640]);
	});

	it("is the top alone where nothing was seen below it", () => {
		expect(rowStarts([])).toEqual([0]);
		expect(
			rowStarts([
				{ row: 0, at: 0 },
				{ row: 2, at: 0 },
			]),
		).toEqual([0]);
	});
});
