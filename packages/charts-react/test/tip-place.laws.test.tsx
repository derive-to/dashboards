import { describe, expect, it } from "vitest";
import { tipPlace } from "../src/tip-place";

// Laws over small worlds of every combination. Placement is judged by what must hold, not by
// the rule that places it: the tooltip stays inside the chart's box and off the marks it is
// about. Where the keys step is `keys.laws.test.tsx`. Which stop and value a pointer finds are
// the charts package's rules (`nearestStop`, `nearestItem`), whose laws are there; what this
// package does with them (the stop lit, the value a click selects) is in `chart.test.tsx` and
// `click.laws.test.tsx`.

const range = (from: number, to: number, step: number) =>
	Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

type Extent = { width: number; height: number };
type Place = { left: number; top: number };
type Ink = { left: number; right: number; top: number; bottom: number };

/** Whether a placed tooltip lies wholly inside its box. */
const inside = (place: Place, tip: Extent, box: Extent) =>
	place.left >= 0 &&
	place.top >= 0 &&
	place.left + tip.width <= box.width &&
	place.top + tip.height <= box.height;

/** Whether a placed tooltip covers any of a stretch of ink. */
const covers = (place: Place, tip: Extent, ink: Ink) =>
	place.left < ink.right &&
	place.left + tip.width > ink.left &&
	place.top < ink.bottom &&
	place.top + tip.height > ink.top;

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
const dotOf = ({ anchor }: (typeof PLACES)[number]): Ink => ({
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
const inkOf = (row: Row): Ink => ({ left: 0, right: row.end, top: row.top, bottom: row.bottom });

/** Whether the tooltip lies on a row's line, up and down. */
const beside = (p: BarPlace, row: Row) =>
	p.place.top < row.bottom && p.place.top + p.tip.height > row.top;

/** A tooltip on its own row's line that covers the ink of a row it lies beside. */
const coversBeside = (p: BarPlace) =>
	beside(p, p.row) && p.reach.some((r) => covers(p.place, p.tip, inkOf(r)));

describe("a ranked bar's tooltip", () => {
	it("never leaves the chart's box", () => {
		expect(BAR_PLACES.filter((p) => !inside(p.place, p.tip, p.box))).toEqual([]);
	});

	it("never covers its own row's bar, tick or number", () => {
		expect(BAR_PLACES.filter((p) => covers(p.place, p.tip, inkOf(p.row)))).toEqual([]);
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
