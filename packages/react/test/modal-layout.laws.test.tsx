import { describe, expect, it } from "vitest";
import { inSight, type ModalLayout, modalLayout } from "../src/drill/modal-layout";

// Laws of where the drill's modal rests, over a small world: every window from a phone to a
// wide desk, crossed with no tile and with tiles from a narrow number to one wider than any
// window. The modal's own rules (`modal-layout.ts`) say how its two sides share it; these say
// what must hold whatever they decide.

const WIDTHS = [320, 390, 640, 641, 700, 807, 808, 900, 1024, 1280, 1440, 1920, 2560];
// Whether a window is a phone's is the stylesheet's question, asked of the window with its
// scrollbar; the width the modal is laid out in leaves the scrollbar out. So a window a little
// over a phone's width, with a scrollbar, is laid out as a desk in under a phone's width.
const SCROLLBAR = { width: 628, phone: false };
const SCREENS = [...WIDTHS.map((width) => ({ width, phone: width <= 640 })), SCROLLBAR];
const HEIGHTS = [480, 700, 900, 1400];
const TILES = [undefined, 200, 320, 500, 701, 900, 1203, 4000];
const EDGE = 24;

type Case = {
	width: number;
	height: number;
	phone: boolean;
	tile: number | undefined;
	at: ModalLayout;
};

const WORLD: Case[] = SCREENS.flatMap(({ width, phone }) =>
	HEIGHTS.flatMap((height) =>
		TILES.map((tile) => ({
			width,
			height,
			phone,
			tile,
			at: modalLayout({ width, height, phone }, tile === undefined ? undefined : { width: tile }),
		})),
	),
);
const desk = WORLD.filter((c) => !c.phone);
const phones = WORLD.filter((c) => c.phone);
const untiled = WORLD.filter((c) => c.tile === undefined);

/** The cases a law does not hold for, as the window and tile they are. */
const broken = (cases: Case[], holds: (c: Case) => boolean) =>
	cases.filter((c) => !holds(c)).map((c) => `${c.width}x${c.height} tile ${String(c.tile)}`);

// The laws, each a question asked of one case.

/** How much room the modal leaves on its four sides. */
const margins = ({ width, height, at }: Case) => [
	at.sheet.left,
	at.sheet.top,
	width - at.sheet.left - at.sheet.width,
	height - at.sheet.top - at.sheet.height,
];
const inside = (c: Case) => margins(c).every((room) => room >= 0);
const edged = (c: Case) => margins(c).every((room) => room >= EDGE);
const isScreen = ({ width, height, at }: Case) =>
	JSON.stringify(at) ===
	JSON.stringify({ sheet: { left: 0, top: 0, width, height }, detail: width, carried: false });
const addsUp = ({ at }: Case) => (at.pane ?? 0) + at.detail + 2 === at.sheet.width;
const carriedAtOwnWidth = ({ tile, at }: Case) => !at.carried || at.pane === tile;
const leastRoom = ({ at }: Case) =>
	at.pane === undefined || (at.detail >= 440 && (at.carried || at.pane >= 320));
const readsWell = ({ at }: Case) => at.pane === undefined || at.detail <= 720;
const carriesNone = ({ at }: Case) => !at.carried;
/** The room a window has for the modal's two sides, inside its edge and its frame. */
const roomIn = (c: { width: number }) => c.width - EDGE * 2 - 2;
/** Whether a window has room for a picture's side beside the details. */
const twoSided = (c: Case) => Math.min(roomIn(c), 1440) >= 320 + 440;
const sidedWhereRoom = (c: Case) => (c.at.pane !== undefined) === twoSided(c);
/** Each window's cases, one for each tile and one for none. */
const byWindow = Map.groupBy(desk, (c) => `${c.width}x${c.height}`);
/** The windows the modal does not rest in one box in, whatever it opened from. */
const manySized = [...byWindow].filter(
	([, cases]) => new Set(cases.map((c) => JSON.stringify(c.at.sheet))).size > 1,
);
const centred = ({ width, height, at }: Case) =>
	Math.abs(at.sheet.left * 2 + at.sheet.width - width) <= 1 &&
	Math.abs(at.sheet.top * 2 + at.sheet.height - height) <= 1;
/** What a tile at its own width would leave the details in the modal's one width. */
const leftBeside = (c: Case) => Math.min(roomIn(c), 1440) - (c.tile ?? Number.NaN);
const carriedWhereItReads = (c: Case) =>
	c.at.carried === (twoSided(c) && leftBeside(c) >= 440 && leftBeside(c) <= 720);

describe("where the drill's modal rests", () => {
	it("is inside the window", () => {
		expect(broken(WORLD, inside)).toEqual([]);
	});

	it("keeps room between itself and the window's edge, off a phone", () => {
		expect(broken(desk, edged)).toEqual([]);
	});

	it("is the whole screen on a phone, with no tile beside the details", () => {
		expect(broken(phones, isScreen)).toEqual([]);
	});

	it("is exactly its two sides and its frame wide", () => {
		expect(broken(desk, addsUp)).toEqual([]);
	});

	it("carries a tile only at the tile's own width", () => {
		expect(broken(WORLD, carriedAtOwnWidth)).toEqual([]);
	});

	it("gives the details their least room beside a tile, and a tile drawn narrower than it is its least", () => {
		expect(broken(desk, leastRoom)).toEqual([]);
	});

	it("is one size in a window whatever it opened from: a wide tile, a narrow one, or none", () => {
		expect(manySized.map(([window]) => window)).toEqual([]);
	});

	it("has a side for the picture exactly where the window has room for both sides", () => {
		expect(broken(desk, sidedWhereRoom)).toEqual([]);
	});

	it("gives the details no more than they read well at beside a picture", () => {
		expect(broken(desk, readsWell)).toEqual([]);
	});

	it("carries nothing where there is no tile: the picture's side holds the step over time alone", () => {
		expect(broken(untiled, carriesNone)).toEqual([]);
	});

	it("is centred in the window", () => {
		expect(broken(desk, centred)).toEqual([]);
	});

	it("carries the tile wherever the details beside it at its own width are a width they read well at", () => {
		expect(broken(desk, carriedWhereItReads)).toEqual([]);
	});
});

// A tile is somewhere to come from only while some of it is in the window.

const VIEW = { width: 1000, height: 800 };
const PLACES = [-600, -300, -1, 0, 400, 799, 800, 1300];
const BOXES = PLACES.flatMap((left) =>
	PLACES.map((top) => ({ left, top, width: 300, height: 300 })),
);
/** How much of a box is inside the window, in whole pixels, counted the slow way: side by side. */
const overlap = (from: number, size: number, room: number) =>
	Math.max(0, Math.min(from + size, room) - Math.max(from, 0));

describe("whether a tile is in the window", () => {
	it("is so exactly when some of it is: a box that only touches an edge from outside is not", () => {
		expect(BOXES.map((box) => inSight(box, VIEW))).toEqual(
			BOXES.map(
				(box) =>
					overlap(box.left, box.width, VIEW.width) * overlap(box.top, box.height, VIEW.height) > 0,
			),
		);
	});
});

// A host may ask for the details' width (`--dd-drill-panel`). Every desk window, crossed with
// every tile and a few widths asked for, from narrower than the details' own least to wider
// than their most.

const ASKED = [300, 480, 720, 5000];
type Asked = Case & { asked: number };
const ASKING: Asked[] = desk.flatMap((c) =>
	ASKED.map((asked) => ({
		...c,
		asked,
		at: modalLayout(
			{ width: c.width, height: c.height, phone: false, detail: asked },
			c.tile === undefined ? undefined : { width: c.tile },
		),
	})),
);
const asAsked = (c: Asked) => c.at.detail === Math.min(c.asked, roomIn(c));
const brokenAsked = (holds: (c: Asked) => boolean) =>
	ASKING.filter((c) => !holds(c)).map(
		(c) => `${c.width}x${c.height} tile ${String(c.tile)} asked ${String(c.asked)}`,
	);

describe("a details width a host asks for", () => {
	it("is the details' width wherever the window has the room, and all the room where it has less", () => {
		expect(brokenAsked(asAsked)).toEqual([]);
	});

	it("leaves the modal inside the window, its two sides adding up to it", () => {
		expect(brokenAsked(inside)).toEqual([]);
		expect(brokenAsked(addsUp)).toEqual([]);
	});

	it("is not asked on a phone, where the drill is the screen", () => {
		const phone = { width: 390, height: 800, phone: true };
		expect(modalLayout({ ...phone, detail: 480 }, { width: 300 })).toEqual(
			modalLayout(phone, { width: 300 }),
		);
	});

	it("is nothing asked when it is no width at all", () => {
		const window = { width: 1440, height: 900, phone: false };
		const plain = modalLayout(window, { width: 500 });
		expect(
			[0, -40, Number.NaN].map((detail) => modalLayout({ ...window, detail }, { width: 500 })),
		).toEqual([plain, plain, plain]);
	});
});
