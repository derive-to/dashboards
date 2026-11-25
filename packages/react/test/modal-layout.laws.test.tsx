import { describe, expect, it } from "vitest";
import { type ModalLayout, modalLayout } from "../src/drill/modal-layout";

// Laws of where the drill's modal rests, over a small world: every window from a phone to a
// wide desk, crossed with no tile and with tiles from a narrow number to one wider than any
// window. The modal's own rules (`modal-layout.ts`) say how its two sides share it; these say
// what must hold whatever they decide.

const WIDTHS = [320, 390, 640, 641, 700, 807, 808, 900, 1024, 1280, 1440, 1920, 2560];
const HEIGHTS = [480, 700, 900, 1400];
const TILES = [undefined, 200, 320, 500, 701, 900, 1203, 4000];
const EDGE = 24;
const PHONE = 640;

type Case = { width: number; height: number; tile: number | undefined; at: ModalLayout };

const WORLD: Case[] = WIDTHS.flatMap((width) =>
	HEIGHTS.flatMap((height) =>
		TILES.map((tile) => ({
			width,
			height,
			tile,
			at: modalLayout({ width, height }, tile === undefined ? undefined : { width: tile }),
		})),
	),
);
const desk = WORLD.filter((c) => c.width > PHONE);
const phones = WORLD.filter((c) => c.width <= PHONE);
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
const neverWider = ({ tile, at }: Case) => at.pane === undefined || at.pane <= (tile ?? 0);
const holdsNone = ({ at }: Case) => at.pane === undefined && !at.carried;
const centred = ({ width, height, at }: Case) =>
	Math.abs(at.sheet.left * 2 + at.sheet.width - width) <= 1 &&
	Math.abs(at.sheet.top * 2 + at.sheet.height - height) <= 1;
const carriedWhereItFits = ({ width, tile, at }: Case) =>
	at.carried === (tile ?? Number.POSITIVE_INFINITY) + 440 <= width - EDGE * 2 - 2;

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

	it("never draws a tile wider than it is", () => {
		expect(broken(desk, neverWider)).toEqual([]);
	});

	it("holds no tile where there is none", () => {
		expect(broken(untiled, holdsNone)).toEqual([]);
	});

	it("is centred in the window", () => {
		expect(broken(desk, centred)).toEqual([]);
	});

	it("carries the tile wherever the details would still have their least room beside it", () => {
		expect(broken(desk, carriedWhereItFits)).toEqual([]);
	});
});
