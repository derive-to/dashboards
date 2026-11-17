import { describe, expect, it } from "vitest";
import { nearestStop, stepStop, tipPlace } from "../src/hover";

// Laws over a small world of every combination: the tooltip never leaves the chart, and the
// keys never step off the stops.

const range = (from: number, to: number, step: number) =>
	Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const BOXES = [
	{ width: 160, height: 90 },
	{ width: 480, height: 240 },
];
const TIPS = [
	{ width: 60, height: 40 },
	{ width: 150, height: 80 },
];
const PLACES = BOXES.flatMap((box) =>
	TIPS.flatMap((tip) =>
		range(0, box.width, 10).flatMap((x) =>
			range(0, box.height, 15).map((y) => ({ box, tip, anchor: { x, y } })),
		),
	),
);

/** Whether a tooltip placed for an anchor sits wholly inside its box. */
const inside = ({ box, tip, anchor }: (typeof PLACES)[number]) => {
	const { left, top } = tipPlace(anchor, tip, box);
	return left >= 0 && top >= 0 && left + tip.width <= box.width && top + tip.height <= box.height;
};

/** Whether a tooltip with room on the right keeps clear of its anchor. */
const clear = ({ box, tip, anchor }: (typeof PLACES)[number]) => {
	const { left } = tipPlace(anchor, tip, box);
	return left > anchor.x || left + tip.width < anchor.x;
};

/** Whether a box has room for a tooltip on one side of its anchor or the other. */
const roomy = ({ box, tip, anchor }: (typeof PLACES)[number]) =>
	anchor.x + 12 + tip.width <= box.width || anchor.x - 12 - tip.width >= 0;

/** A tooltip that covers its stop although the box had room for it beside it. */
const crowds = (place: (typeof PLACES)[number]) => roomy(place) && !clear(place);

const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "a"];
const SNAPS = ["x", "y", "nearest"] as const;
const STEPS = SNAPS.flatMap((snap) =>
	KEYS.flatMap((key) =>
		range(1, 4, 1).flatMap((count) =>
			[undefined, ...range(0, count - 1, 1)].map((index) => ({ snap, key, count, index })),
		),
	),
);

/** Whether a key's step lands on a stop, or nowhere. */
const lands = ({ snap, key, count, index }: (typeof STEPS)[number]) => {
	const next = stepStop(key, snap, { index, count });
	return next === undefined || (Number.isInteger(next) && next >= 0 && next < count);
};

describe("the tooltip", () => {
	it("never leaves the chart's box, wherever its stop is", () => {
		expect(PLACES.filter((place) => !inside(place))).toEqual([]);
	});

	it("keeps clear of its stop when the box is wide enough for it on either side", () => {
		expect(PLACES.filter((place) => crowds(place))).toEqual([]);
	});
});

describe("the keys", () => {
	it("step only onto stops", () => {
		expect(STEPS.filter((step) => !lands(step))).toEqual([]);
	});

	it("go across for stops along x and up and down for ranked bars", () => {
		expect(stepStop("ArrowRight", "x", { index: 0, count: 3 })).toBe(1);
		expect(stepStop("ArrowDown", "x", { index: 0, count: 3 })).toBeUndefined();
		expect(stepStop("ArrowDown", "y", { index: 0, count: 3 })).toBe(1);
		expect(stepStop("ArrowLeft", "nearest", { index: undefined, count: 3 })).toBe(2);
	});
});

describe("the pointer", () => {
	const stop = (x: number, y: number) => ({ x, y, title: "", items: [] });
	const stops = [stop(0, 0), stop(100, 50), stop(40, 100)];

	it("finds the nearest stop by the scene's snap", () => {
		expect(nearestStop({ snap: "x", stops }, { x: 45, y: 0 })).toBe(2);
		expect(nearestStop({ snap: "y", stops }, { x: 0, y: 40 })).toBe(1);
		expect(nearestStop({ snap: "nearest", stops }, { x: 10, y: 20 })).toBe(0);
		expect(nearestStop({ snap: "x", stops: [] }, { x: 0, y: 0 })).toBeUndefined();
	});
});

/** Rows of ranked bars 24px tall down a box, each one's ink ending at its own place. */
const ENDS = [60, 220, 140, 300, 90];
const rowsIn = (height: number) =>
	range(0, Math.floor(height / 24) - 1, 1).map((i) => ({
		top: i * 24,
		bottom: i * 24 + 24,
		end: ENDS[i % ENDS.length] ?? 0,
	}));
const BAR_BOXES = [
	{ width: 320, height: 120 },
	{ width: 480, height: 240 },
];
const BAR_TIPS = [
	{ width: 120, height: 40 },
	{ width: 200, height: 64 },
];
/** Every hovered row, with the pointer anywhere along it and with the keyboard (at the bar's end). */
const BAR_PLACES = BAR_BOXES.flatMap((box) =>
	BAR_TIPS.flatMap((tip) => {
		const ink = rowsIn(box.height);
		return ink.flatMap((row) =>
			[row.end, ...range(0, box.width, 40)].map((x) => {
				const anchor = { x, y: (row.top + row.bottom) / 2, row, ink };
				return { box, tip, row, ink, anchor, place: tipPlace(anchor, tip, box) };
			}),
		);
	}),
);
type BarPlace = (typeof BAR_PLACES)[number];

/** Whether the tooltip lies over a band, up and down. */
const over = (p: BarPlace, band: { top: number; bottom: number }) =>
	p.place.top < band.bottom && p.place.top + p.tip.height > band.top;

const insideBox = (p: BarPlace) =>
	p.place.left >= 0 &&
	p.place.top >= 0 &&
	p.place.left + p.tip.width <= p.box.width &&
	p.place.top + p.tip.height <= p.box.height;

/** Beside its row, it is right of the ink of every row it lies over. */
const clearOfInk = (p: BarPlace) =>
	!over(p, p.row) || p.ink.every((r) => !over(p, r) || p.place.left >= r.end);

/** Whether there is room for the tooltip over or under its row. */
const roomOff = (p: BarPlace) =>
	p.row.top - 4 - p.tip.height >= 0 || p.row.bottom + 4 + p.tip.height <= p.box.height;

/** Whether there is room on the row's line (centred, hanging or standing), right of the ink it covers. */
function roomBeside(p: BarPlace) {
	const tops = [p.anchor.y - p.tip.height / 2, p.row.top, p.row.bottom - p.tip.height];
	return tops.some((wanted) => {
		const top = Math.max(0, Math.min(wanted, p.box.height - p.tip.height));
		const covered = p.ink.filter((r) => r.bottom > top && r.top < top + p.tip.height);
		return Math.max(0, ...covered.map((r) => r.end)) + 12 + p.tip.width <= p.box.width;
	});
}

/** Covers ink although the box had room to keep clear of it. */
const coversInk = (p: BarPlace) => (roomBeside(p) || roomOff(p)) && !clearOfInk(p);
/** Leaves its row's line although there was room on it. */
const leavesLine = (p: BarPlace) => roomBeside(p) && !over(p, p.row);
/** Lies over its row, off its line, although there was room over or under it. */
const coversRow = (p: BarPlace) => !roomBeside(p) && roomOff(p) && over(p, p.row);

describe("a ranked bar's tooltip", () => {
	it("never leaves the chart's box", () => {
		expect(BAR_PLACES.filter((p) => !insideBox(p))).toEqual([]);
	});

	it("never covers the bar, tick or value of a row it lies beside, when the box has room", () => {
		expect(BAR_PLACES.filter((p) => coversInk(p))).toEqual([]);
	});

	it("sits on its row's line whenever there is room right of the ink", () => {
		expect(BAR_PLACES.filter((p) => leavesLine(p))).toEqual([]);
	});

	it("else leaves its row clear, over it or under it", () => {
		expect(BAR_PLACES.filter((p) => coversRow(p))).toEqual([]);
	});

	it("follows the pointer along its row, right of the pointer", () => {
		const row = { top: 48, bottom: 72, end: 140 };
		const anchor = { x: 200, y: 60, row, ink: [row] };
		expect(tipPlace(anchor, { width: 120, height: 40 }, { width: 480, height: 240 })).toEqual({
			left: 212,
			top: 40,
		});
	});
});
