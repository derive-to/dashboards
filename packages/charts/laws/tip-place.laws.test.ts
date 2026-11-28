import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Anchor, CLEAR, EDGE, type Ink, inkOf, tipOutside, tipPlace } from "../src/scene/tip";

// Laws over small worlds of every combination, and over worlds drawn at random. Placement is
// judged by what must hold, not by the rule that places it: the tooltip stays inside the chart's
// box, and it covers none of what its stop lights, a margin clear of it, wherever the box has
// room for it beside that. Where the keys step is charts-react's `keys.laws.test.tsx`. Which
// stop and value a pointer finds are `nearestStop` and `nearestItem`, whose laws are
// `nearest.laws.test.ts`.

const range = (from: number, to: number, step: number) =>
	Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

type Extent = { width: number; height: number };
type Place = { left: number; top: number };
type Edges = { left: number; right: number; top: number; bottom: number };

/** The room a tooltip leaves round what it is about, a pixel short of its own for rounding. */
const MARGIN = CLEAR - 1;

/** Whether a placed tooltip lies wholly inside its box. */
const inside = (place: Place, tip: Extent, box: Extent) =>
	place.left >= 0 &&
	place.top >= 0 &&
	place.left + tip.width <= box.width &&
	place.top + tip.height <= box.height;

/** Whether a placed tooltip, grown by a margin each way, covers any of a stretch of ink. */
const covers = (place: Place, tip: Extent, ink: Edges, margin = 0) =>
	place.left - margin < ink.right &&
	place.left + tip.width + margin > ink.left &&
	place.top - margin < ink.bottom &&
	place.top + tip.height + margin > ink.top;

/** The edges round a shape's points. */
const edgesOf = (shape: Ink): Edges => ({
	left: Math.min(...shape.map(([x]) => x)),
	right: Math.max(...shape.map(([x]) => x)),
	top: Math.min(...shape.map(([, y]) => y)),
	bottom: Math.max(...shape.map(([, y]) => y)),
});

const corners = (e: Edges): Ink => [
	[e.left, e.top],
	[e.right, e.top],
	[e.right, e.bottom],
	[e.left, e.bottom],
];

// Stops along x, in boxes wider than two tooltips side by side and a margin: every stop has
// room for its tooltip on one side or the other.
const BOXES = [
	{ width: 400, height: 200 },
	{ width: 480, height: 240 },
];
const TIPS = [
	{ width: 60, height: 40 },
	{ width: 150, height: 80 },
];
const PLACES = BOXES.flatMap((box) =>
	TIPS.flatMap((tip) =>
		range(0, box.width, 10).flatMap((x) =>
			range(0, box.height, 15).map((y) => {
				const anchor = { x, y };
				return { box, tip, anchor, place: tipPlace(anchor, tip, box) };
			}),
		),
	),
);

/** The point a stop's tooltip is about, as ink a pixel wide. */
const dotOf = ({ anchor }: (typeof PLACES)[number]): Edges => ({
	left: anchor.x,
	right: anchor.x + 1,
	top: anchor.y,
	bottom: anchor.y + 1,
});

describe("the tooltip", () => {
	it("never leaves the chart's box, wherever its stop is", () => {
		expect(PLACES.filter((p) => !inside(p.place, p.tip, p.box))).toEqual([]);
	});

	it("never covers its stop", () => {
		expect(PLACES.filter((p) => covers(p.place, p.tip, dotOf(p)))).toEqual([]);
	});
});

// A mark of area (a column, a cell, a segment) anywhere in a box with room for the tooltip
// beside it: across, a tooltip and a margin each side of the mark; or down, the same over and
// under it.
const sizes = fc.record({
	width: fc.integer({ min: 24, max: 260 }),
	height: fc.integer({ min: 16, max: 120 }),
});
const marked = fc
	.record({
		mark: sizes,
		tip: sizes,
		across: fc.boolean(),
		at: fc.tuple(
			fc.double({ min: 0, max: 1, noNaN: true }),
			fc.double({ min: 0, max: 1, noNaN: true }),
		),
		spare: fc.tuple(fc.integer({ min: 0, max: 200 }), fc.integer({ min: 0, max: 200 })),
	})
	.map(({ mark, tip, across, at, spare }) => {
		const room = 2 * CLEAR;
		const box = across
			? {
					width: mark.width + 2 * tip.width + room + spare[0],
					height: Math.max(mark.height, tip.height) + spare[1],
				}
			: {
					width: Math.max(mark.width, tip.width) + spare[0],
					height: mark.height + 2 * tip.height + room + spare[1],
				};
		const edges = {
			left: at[0] * (box.width - mark.width),
			top: at[1] * (box.height - mark.height),
			right: 0,
			bottom: 0,
		};
		edges.right = edges.left + mark.width;
		edges.bottom = edges.top + mark.height;
		const anchor: Anchor = {
			x: (edges.left + edges.right) / 2,
			y: (edges.top + edges.bottom) / 2,
			ink: [corners(edges)],
		};
		return { box, tip, edges, anchor, place: tipPlace(anchor, tip, box) };
	});

// A column of dots, as a crosshair lights the values at one place along x, and the same dots
// as a scatter's bubbles of any size.
const dotted = fc
	.record({
		tip: sizes,
		ys: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 1, maxLength: 6 }),
		r: fc.integer({ min: 3, max: 40 }),
		at: fc.double({ min: 0, max: 1, noNaN: true }),
		spare: fc.integer({ min: 0, max: 200 }),
	})
	.map(({ tip, ys, r, at, spare }) => {
		const box = {
			width: 2 * r + 2 * (tip.width + CLEAR) + spare,
			height: Math.max(tip.height, 2 * r) + 160,
		};
		const x = r + at * (box.width - 2 * r);
		const ink = ys.map((y) =>
			corners({
				left: x - r,
				right: x + r,
				top: r + y * (box.height - 2 * r) - r,
				bottom: r + y * (box.height - 2 * r) + r,
			}),
		);
		const tops = ink.map((shape) => edgesOf(shape));
		const anchor: Anchor = {
			x,
			y: (Math.min(...tops.map((e) => e.top)) + Math.max(...tops.map((e) => e.bottom))) / 2,
			ink,
		};
		return { box, tip, ink, anchor, place: tipPlace(anchor, tip, box) };
	});

// A ribbon across a box, rising or falling by no more than the box has to spare: over or under
// it, everywhere along it, there is room for the tooltip and its margin.
const ribbons = fc
	.record({
		tip: fc.record({
			width: fc.integer({ min: 40, max: 200 }),
			height: fc.integer({ min: 20, max: 80 }),
		}),
		rise: fc.integer({ min: -160, max: 160 }),
		low: fc.double({ min: 0, max: 1, noNaN: true }),
		thick: fc.integer({ min: 2, max: 60 }),
		at: fc.double({ min: 0.05, max: 0.95, noNaN: true }),
		spare: fc.integer({ min: 0, max: 120 }),
	})
	.map(({ tip, rise, low, thick, at, spare }) => {
		const box = { width: 600, height: 2 * (tip.height + CLEAR) + thick + Math.abs(rise) + spare };
		const y0 = low * (box.height - thick - Math.abs(rise)) + Math.max(0, -rise);
		const y1 = y0 + rise;
		const steps = range(0, 20, 1).map((i) => i / 20);
		// A smooth step from one height to the other, as a flow's ribbon is drawn.
		const ease = (t: number) => t * t * (3 - 2 * t);
		const upper = steps.map((t) => [100 + t * 400, y0 + (y1 - y0) * ease(t)] as const);
		const outline: Ink = [...upper, ...upper.toReversed().map(([x, y]) => [x, y + thick] as const)];
		const anchor: Anchor = {
			x: 100 + at * 400,
			y: y0 + (y1 - y0) * ease(at) + thick / 2,
			ink: [outline],
		};
		return { box, tip, outline, anchor, place: tipPlace(anchor, tip, box) };
	});

/** Whether a point lies inside a shape, by the crossings of a ray from it. */
function holds(shape: Ink, x: number, y: number) {
	let odd = false;
	let last = shape.at(-1);
	for (const point of shape) {
		if (last !== undefined) {
			const [x0, y0] = last;
			const [x1, y1] = point;
			if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
		}
		last = point;
	}
	return odd;
}

/** Whether a placed tooltip, grown by a margin, holds any point of a shape or the shape any of its corners. */
const coversShape = (place: Place, tip: Extent, shape: Ink, margin: number) => {
	const e = {
		left: place.left - margin,
		right: place.left + tip.width + margin,
		top: place.top - margin,
		bottom: place.top + tip.height + margin,
	};
	const inBox = (x: number, y: number) => x > e.left && x < e.right && y > e.top && y < e.bottom;
	// Every point along the shape's edges, a pixel apart, and the box's own corners and middle.
	const along = shape.flatMap((point, i) => {
		const next = shape[(i + 1) % shape.length] ?? point;
		const n = Math.max(1, Math.ceil(Math.hypot(next[0] - point[0], next[1] - point[1])));
		return range(0, n - 1, 1).map(
			(k) =>
				[
					point[0] + ((next[0] - point[0]) * k) / n,
					point[1] + ((next[1] - point[1]) * k) / n,
				] as const,
		);
	});
	return (
		along.some(([x, y]) => inBox(x, y)) ||
		[
			[e.left + 1, e.top + 1],
			[e.right - 1, e.top + 1],
			[e.left + 1, e.bottom - 1],
			[e.right - 1, e.bottom - 1],
		].some(([x = 0, y = 0]) => holds(shape, x, y))
	);
};

describe("a tooltip beside what its stop lights", () => {
	it("never leaves the chart's box", () => {
		fc.assert(fc.property(marked, ({ box, tip, place }) => inside(place, tip, box)));
		fc.assert(fc.property(dotted, ({ box, tip, place }) => inside(place, tip, box)));
		fc.assert(fc.property(ribbons, ({ box, tip, place }) => inside(place, tip, box)));
	});

	it("covers none of a mark of area, a margin clear, when the box has room beside it", () => {
		fc.assert(fc.property(marked, ({ tip, edges, place }) => !covers(place, tip, edges, MARGIN)));
	});

	it("covers none of a crosshair's dots, nor a bubble, a margin clear, when the box has room beside them", () => {
		fc.assert(
			fc.property(dotted, ({ tip, ink, place }) =>
				ink.every((shape) => !covers(place, tip, edgesOf(shape), MARGIN)),
			),
		);
	});

	it("covers none of a ribbon, a margin clear, when the box has room over or under it", () => {
		fc.assert(
			fc.property(ribbons, ({ tip, outline, place }) => !coversShape(place, tip, outline, MARGIN)),
		);
	});
});

describe("what a stop lights", () => {
	const item = { key: "v", label: "V", value: "1", color: "#000", x: 50, y: 40 };

	it("is its mark, not its band, when it has one", () => {
		const mark = { x: 40, y: 30, width: 20, height: 20 };
		const stop = {
			key: "a",
			x: 50,
			y: 40,
			title: "A",
			items: [item],
			band: { x: 0, y: 0, width: 200, height: 100 },
			mark,
		};
		expect(inkOf(stop).map((shape) => edgesOf(shape))).toEqual([
			{ left: 40, right: 60, top: 30, bottom: 50 },
		]);
	});

	it("is a column's whole band, where its bars are", () => {
		const band = { x: 30, y: 10, width: 40, height: 200 };
		const stop = { key: "a", x: 50, y: 40, title: "A", items: [item], band };
		expect(inkOf(stop).map((shape) => edgesOf(shape))).toEqual([
			{ left: 30, right: 70, top: 10, bottom: 210 },
		]);
	});

	it("is the dot lit on a value along a line, and the ring round a bubble", () => {
		const along = inkOf({ key: "a", x: 50, y: 40, title: "A", items: [item] }).map((shape) =>
			edgesOf(shape),
		);
		const bubble = inkOf({ key: "a", x: 50, y: 40, title: "A", items: [{ ...item, r: 20 }] }).map(
			(shape) => edgesOf(shape),
		);
		const [dot] = along;
		const [ring] = bubble;
		expect(dot !== undefined && dot.left < 50 && dot.right > 50).toBe(true);
		expect(ring !== undefined && ring.right - ring.left > 40).toBe(true);
	});
});

// Rows of ranked bars 24px tall down boxes tall enough that every row has room over or under
// it for its tooltip, each row's bar, tick and number reaching their own place.
const ENDS = [60, 220, 140, 300, 90];
const rowsIn = (height: number) =>
	range(0, Math.floor(height / 24) - 1, 1).map((i) => ({
		top: i * 24,
		bottom: i * 24 + 24,
		end: ENDS[i % ENDS.length] ?? 0,
	}));
type Row = ReturnType<typeof rowsIn>[number];
const BAR_BOXES = [
	{ width: 320, height: 240 },
	{ width: 480, height: 240 },
];
const BAR_TIPS = [
	{ width: 120, height: 40 },
	{ width: 200, height: 64 },
];
/** Every hovered row, with the pointer anywhere along it and with the keyboard (at the bar's end). */
const BAR_PLACES = BAR_BOXES.flatMap((box) =>
	BAR_TIPS.flatMap((tip) => {
		const reach = rowsIn(box.height);
		return reach.flatMap((row) =>
			[row.end, ...range(0, box.width, 40)].map((x) => {
				const anchor = { x, y: (row.top + row.bottom) / 2, row, rows: reach };
				return { box, tip, row, reach, anchor, place: tipPlace(anchor, tip, box) };
			}),
		);
	}),
);
type BarPlace = (typeof BAR_PLACES)[number];

/** A row's ink: from the plot's left to as far as its bar, tick and number reach. */
const inkOfRow = (row: Row): Edges => ({
	left: 0,
	right: row.end,
	top: row.top,
	bottom: row.bottom,
});

/** Whether the tooltip lies on a row's line, up and down. */
const beside = (p: BarPlace, row: Row) =>
	p.place.top < row.bottom && p.place.top + p.tip.height > row.top;

/** A tooltip on its own row's line that covers the ink of a row it lies beside. */
const coversBeside = (p: BarPlace) =>
	beside(p, p.row) && p.reach.some((r) => covers(p.place, p.tip, inkOfRow(r)));

describe("a ranked bar's tooltip", () => {
	it("never leaves the chart's box", () => {
		expect(BAR_PLACES.filter((p) => !inside(p.place, p.tip, p.box))).toEqual([]);
	});

	it("never covers its own row's bar, tick or number", () => {
		expect(BAR_PLACES.filter((p) => covers(p.place, p.tip, inkOfRow(p.row)))).toEqual([]);
	});

	it("leaves space around the pointer on a ranked row", () => {
		const nearPointer = BAR_PLACES.filter(({ anchor, place, tip }) =>
			covers(place, tip, {
				left: anchor.x - 8,
				right: anchor.x + 8,
				top: anchor.y - 8,
				bottom: anchor.y + 8,
			}),
		);
		expect(nearPointer.length).toBe(0);
	});

	it("on its row's line, covers no other row's ink either", () => {
		expect(BAR_PLACES.filter((p) => coversBeside(p))).toEqual([]);
	});
});

// A box too short for its tooltip: the small chart beside a headline number is 44 pixels tall,
// and a tooltip of one value is about twice that. Such a tooltip stands outside the box.
describe("a tooltip its box is too short to hold", () => {
	const world = fc.record({
		box: fc.record({
			width: fc.integer({ min: 40, max: 400 }),
			height: fc.integer({ min: 20, max: 60 }),
		}),
		tip: fc.record({
			width: fc.integer({ min: 60, max: 304 }),
			height: fc.integer({ min: 61, max: 200 }),
		}),
		room: fc.record({
			left: fc.integer({ min: 0, max: 900 }),
			right: fc.integer({ min: 0, max: 900 }),
			top: fc.integer({ min: 0, max: 700 }),
			bottom: fc.integer({ min: 0, max: 700 }),
		}),
		at: fc.double({ min: 0, max: 1, noNaN: true }),
	});
	const placed = ({ box, tip, room, at }: typeof world extends fc.Arbitrary<infer W> ? W : never) =>
		tipOutside({ x: at * box.width, y: box.height / 2 }, tip, box, room);

	it("covers none of the box, wherever its stop is", () => {
		fc.assert(
			fc.property(world, (w) => {
				const { top } = placed(w);
				expect(top + w.tip.height <= 0 || top >= w.box.height).toBe(true);
			}),
		);
	});

	it("stands over the box wherever the window has room over it, and under it only where it has none over and has room under", () => {
		fc.assert(
			fc.property(world, (w) => {
				const over = w.room.top - w.tip.height >= EDGE + 10;
				const under = w.room.bottom - w.tip.height >= EDGE + 10;
				expect(placed(w).top < 0).toBe(over || !under);
			}),
		);
	});

	it("stays inside the window sideways, an edge's room from it, wherever the window is wide enough", () => {
		fc.assert(
			fc.property(world, (w) => {
				const { left } = placed(w);
				const wide = w.room.left + w.box.width + w.room.right;
				fc.pre(wide >= w.tip.width + 2 * EDGE);
				expect(left + w.room.left).toBeGreaterThanOrEqual(EDGE);
				expect(left + w.room.left + w.tip.width).toBeLessThanOrEqual(wide - EDGE);
			}),
		);
	});

	it("is centred on its stop where the window leaves it the room", () => {
		const box = { width: 250, height: 44 };
		const tip = { width: 146, height: 82 };
		const room = { left: 600, right: 600, top: 400, bottom: 400 };
		expect(tipOutside({ x: 100, y: 20 }, tip, box, room)).toEqual({ left: 27, top: -92 });
		// At the window's right edge it is pushed back inside; with no room over it, it stands under.
		expect(tipOutside({ x: 240, y: 20 }, tip, box, { ...room, right: 10, top: 40 })).toEqual({
			left: 106,
			top: 54,
		});
	});
});
