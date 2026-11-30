import { describe, expect, it } from "vitest";
import {
	inSight,
	type ModalLayout,
	modalLayout,
	restingHeight,
	type Sizing,
	sheetHeight,
} from "../src/drill/modal-layout";

// Laws of where the drill's modal rests, over a small world: every window from a phone to a
// wide desk, crossed with heights from a short laptop to a tall screen. The modal's own rules
// (`modal-layout.ts`) say how wide the column is and whether the chart goes on top; these say
// what must hold whatever they decide.

const WIDTHS = [320, 390, 640, 641, 700, 772, 773, 807, 900, 1024, 1280, 1366, 1512, 1920, 2560];
// Whether a window is a phone's is the stylesheet's question, asked of the window with its
// scrollbar; the width the modal is laid out in leaves the scrollbar out. So a window a little
// over a phone's width, with a scrollbar, is laid out as a desk in under a phone's width.
const SCROLLBAR = { width: 628, phone: false };
const SCREENS = [...WIDTHS.map((width) => ({ width, phone: width <= 640 })), SCROLLBAR];
const HEIGHTS = [480, 600, 650, 715, 716, 717, 720, 860, 900, 1400];
const EDGE = 24;

type Case = { width: number; height: number; phone: boolean; at: ModalLayout };

const WORLD: Case[] = SCREENS.flatMap(({ width, phone }) =>
	HEIGHTS.map((height) => ({ width, height, phone, at: modalLayout({ width, height, phone }) })),
);
const desk = WORLD.filter((c) => !c.phone);
const phones = WORLD.filter((c) => c.phone);

/** The cases a law does not hold for, as the window they are. */
const broken = (cases: Case[], holds: (c: Case) => boolean) =>
	cases.filter((c) => !holds(c)).map((c) => `${String(c.width)}x${String(c.height)}`);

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
	JSON.stringify({ sheet: { left: 0, top: 0, width, height }, detail: width, top: false });
/** The room a window has for the column, inside its edge and its frame. */
const roomIn = (c: { width: number }) => c.width - EDGE * 2 - 2;
const oneColumn = (c: Case) =>
	c.at.detail === Math.min(720, roomIn(c)) && c.at.sheet.width === c.at.detail + 2;
const centred = ({ width, height, at }: Case) =>
	Math.abs(at.sheet.left * 2 + at.sheet.width - width) <= 1 &&
	Math.abs(at.sheet.top * 2 + at.sheet.height - height) <= 1;
const toppedWhereRoom = (c: Case) => c.at.top === (!c.phone && c.at.sheet.height >= 668);
/** The same window, taller by some. */
const taller = (c: Case, by: number) =>
	modalLayout({ width: c.width, height: c.height + by, phone: c.phone });
const keepsTop = (c: Case) => !c.at.top || [1, 50, 400].every((by) => taller(c, by).top);

describe("where the drill's modal rests", () => {
	it("is inside the window", () => {
		expect(broken(WORLD, inside)).toEqual([]);
	});

	it("keeps room between itself and the window's edge, off a phone", () => {
		expect(broken(desk, edged)).toEqual([]);
	});

	it("is the whole screen on a phone, with no chart on top", () => {
		expect(broken(phones, isScreen)).toEqual([]);
	});

	it("is one column, as wide as the details read best or the room the window has where that is less", () => {
		expect(broken(desk, oneColumn)).toEqual([]);
	});

	it("is centred in the window", () => {
		expect(broken(desk, centred)).toEqual([]);
	});

	it("has room for the chart on top exactly where a full-height sheet is 668 or more, never on a phone", () => {
		expect(broken(WORLD, toppedWhereRoom)).toEqual([]);
	});

	it("never loses the chart on top by making the window taller", () => {
		expect(broken(desk, keepsTop)).toEqual([]);
	});

	it("gives the chart on top at a laptop's 1512 by 860, and none at 1366 by 650", () => {
		const at = (width: number, height: number) => modalLayout({ width, height, phone: false });
		expect([at(1512, 860).top, at(1366, 650).top]).toEqual([true, false]);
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

// A host may ask for the column's width (`--dd-drill-panel`). Every desk window, crossed with
// a few widths asked for, from narrower than the details read well at to wider than any window.

const ASKED = [300, 480, 720, 5000];
type Asked = Case & { asked: number };
const ASKING: Asked[] = desk.flatMap((c) =>
	ASKED.map((asked) => ({
		...c,
		asked,
		at: modalLayout({ width: c.width, height: c.height, phone: false, detail: asked }),
	})),
);
const asAsked = (c: Asked) => c.at.detail === Math.min(c.asked, roomIn(c));
const brokenAsked = (holds: (c: Asked) => boolean) =>
	ASKING.filter((c) => !holds(c)).map(
		(c) => `${String(c.width)}x${String(c.height)} asked ${String(c.asked)}`,
	);
/** The sheet as tall and as high as with nothing asked: a width asked moves only the sides. */
const sameHeight = (c: Asked) => {
	const plain = modalLayout({ width: c.width, height: c.height, phone: false }).sheet;
	return c.at.sheet.top === plain.top && c.at.sheet.height === plain.height;
};

describe("a column width a host asks for", () => {
	it("is the column's width wherever the window has the room, and all the room where it has less", () => {
		expect(brokenAsked(asAsked)).toEqual([]);
	});

	it("leaves the modal inside the window, centred, its frame around the column", () => {
		expect(brokenAsked(inside)).toEqual([]);
		expect(brokenAsked(centred)).toEqual([]);
		expect(brokenAsked((c) => c.at.sheet.width === c.at.detail + 2)).toEqual([]);
	});

	it("moves neither the sheet's top edge nor its full height", () => {
		expect(brokenAsked(sameHeight)).toEqual([]);
	});

	it("is not asked on a phone, where the drill is the screen", () => {
		const phone = { width: 390, height: 800, phone: true };
		expect(modalLayout({ ...phone, detail: 480 })).toEqual(modalLayout(phone));
	});

	it("is nothing asked when it is no width at all", () => {
		const window = { width: 1440, height: 900, phone: false };
		const plain = modalLayout(window);
		expect([0, -40, Number.NaN].map((detail) => modalLayout({ ...window, detail }))).toEqual([
			plain,
			plain,
			plain,
		]);
	});
});

// How tall the sheet is: every full height a window gives, crossed with what it holds, from
// nothing to far more than fits, settled or not, with an answer on its way or not.

const FULLS = [0, 200, 399, 400, 401, 602, 668, 780];
const CONTENTS = [0, 1, 120, 397.5, 398, 504, 700, 776, 777.2, 778, 779, 3000];
const WAS = [0, 400, 506, 780];
const RESTED = [0, 506, 780];
const STATES = [true, false].flatMap((settled) =>
	[true, false].flatMap((busy) => RESTED.map((rested) => ({ settled, busy, rested }))),
);
const SIZINGS: Sizing[] = FULLS.flatMap((full) =>
	CONTENTS.flatMap((content) =>
		WAS.flatMap((was) =>
			STATES.map((state) => ({ ...state, full, content, was: Math.min(was, full) })),
		),
	),
);
const brokenSizing = (holds: (s: Sizing) => boolean) =>
	SIZINGS.filter((s) => !holds(s)).map((s) => JSON.stringify(s));

// The laws, each a question asked of one sizing.
const neverTaller = (s: Sizing) => sheetHeight(s) <= s.full;
const neverShorter = (s: Sizing) => !s.settled || s.busy || sheetHeight(s) >= Math.min(400, s.full);
const fullUntilSettled = (s: Sizing) => s.settled || sheetHeight(s) === s.full;
const keptWhileBusy = (s: Sizing) => !s.settled || !s.busy || sheetHeight(s) === s.was;
/** What it holds and its frame, where that is between its least and full height. */
const fits = (s: Sizing) => {
	const wants = Math.ceil(s.content) + 2;
	return (
		wants < Math.min(400, s.full) || wants > s.full || restingHeight(s.content, s.full) === wants
	);
};
const stillPastFull = (s: Sizing) =>
	s.content + 2 < s.full ||
	restingHeight(s.content, s.full) === restingHeight(s.content + 500, s.full);
const grows = (s: Sizing) =>
	restingHeight(s.content, s.full) <= restingHeight(s.content + 1, s.full);
const atRest = (s: Sizing) => s.settled && !s.busy;
const fitsAtFirstRest = (s: Sizing) =>
	!atRest(s) || s.rested > 0 || sheetHeight(s) === restingHeight(s.content, s.full);
const neverShorterThanRested = (s: Sizing) =>
	!atRest(s) || sheetHeight(s) >= Math.min(s.rested, s.full);
/** The heights a sheet rests at as one answer after another lands, each resting on the last. */
function restsOver(full: number, contents: readonly number[]): number[] {
	const heights: number[] = [];
	for (const content of contents) {
		const rested = heights.at(-1) ?? 0;
		heights.push(sheetHeight({ full, content, was: rested, rested, settled: true, busy: false }));
	}
	return heights;
}
/** Every run of three answers a full height can see, with a height in it shorter than the one before. */
const shrunkRuns = FULLS.flatMap((full) =>
	CONTENTS.flatMap((a) => CONTENTS.flatMap((b) => CONTENTS.map((c) => [a, b, c])))
		.filter((run) => restsOver(full, run).some((height, i, all) => height < (all[i - 1] ?? 0)))
		.map((run) => JSON.stringify({ full, run })),
);

describe("how tall the sheet is", () => {
	it("is never taller than full height", () => {
		expect(brokenSizing(neverTaller)).toEqual([]);
	});

	it("is never shorter than 400 once settled, or full height where that is less", () => {
		expect(brokenSizing(neverShorter)).toEqual([]);
	});

	it("is full height until the opening move has ended and the first answer has landed", () => {
		expect(brokenSizing(fullUntilSettled)).toEqual([]);
	});

	it("keeps the height it had while an answer is on its way", () => {
		expect(brokenSizing(keptWhileBusy)).toEqual([]);
	});

	it("is what it holds and its frame, where that is between its least and full height", () => {
		expect(brokenSizing(fits)).toEqual([]);
	});

	it("does not change when what it holds changes only past what fits", () => {
		expect(brokenSizing(stillPastFull)).toEqual([]);
	});

	it("grows with what it holds, never the other way", () => {
		expect(brokenSizing(grows)).toEqual([]);
	});

	it("is as tall as what it holds the first time it rests", () => {
		expect(brokenSizing(fitsAtFirstRest)).toEqual([]);
	});

	it("is never shorter than it has rested, where the window still has that room", () => {
		expect(brokenSizing(neverShorterThanRested)).toEqual([]);
	});

	it("never gets shorter from one answer to the next: stepping along a chart's marks does not bounce it", () => {
		expect(shrunkRuns).toEqual([]);
	});
});
