import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

// The test page lays nothing out: every box is empty, and the window has no width. So the
// modal is given a window and its tile a box, as a browser would give them, to see what it
// holds when it opens from a tile in view.

const WINDOW = { width: 1440, height: 900 };
// A tile half the page wide: beside it, in the modal's one width, the details read well.
const TILE = { left: 600, top: 200, width: 700, height: 300 };
/** The modal's one width in this window: the room inside its edges, and its frame. */
const SHEET = WINDOW.width - 24 * 2;

const NOWHERE = { left: 0, top: 0, width: 0, height: 0 };

/** The box of an element in these tests: a tile's, the width a host asks the details to be, or none. */
function boxOf(node: HTMLElement, tile: typeof TILE, asked: number) {
	if (node.classList.contains("dd-tile")) return tile;
	return node.classList.contains("dd-drill-asked") ? { ...NOWHERE, width: asked } : NOWHERE;
}

/**
 * Every box empty but a tile's, which stands where it is told, and the element the modal reads
 * a host's `--dd-drill-panel` off, which is as wide as `asked` (nothing asked, by default).
 */
function boxes(tile: typeof TILE, asked = 0) {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box(
		this: HTMLElement,
	) {
		const at = boxOf(this, tile, asked);
		return {
			...at,
			x: at.left,
			y: at.top,
			right: at.left + at.width,
			bottom: at.top + at.height,
			toJSON: () => at,
		};
	});
}

function layOut() {
	vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(WINDOW.width);
	vi.stubGlobal("innerWidth", WINDOW.width);
	vi.stubGlobal("innerHeight", WINDOW.height);
	boxes(TILE);
}

beforeEach(layOut);
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const show = () =>
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);

const openRow = async () => {
	fireEvent.click(
		await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u }),
	);
	return screen.findByRole("dialog", { name: "By status" });
};

/** A length the modal wrote in pixels, as a number. */
const px = (value = "") => Number(value.replace("px", ""));

describe("the dashboard's drill, opened from a tile in view", () => {
	it("holds the tile again at its left, at the tile's own size, with the mark it opened from marked", async () => {
		show();
		const modal = await openRow();
		const origin = modal.querySelector<HTMLElement>(".dd-drill-origin");
		expect(px(origin?.style.inlineSize)).toBe(TILE.width);
		const cell = origin?.querySelector<HTMLElement>(".dd-drill-origin-cell");
		expect(px(cell?.style.blockSize)).toBe(TILE.height);
		expect(cell?.dataset["kind"]).toBe("table");
		// The tile is the tile: its title, its rows, and the row that was clicked marked.
		expect(within(origin as HTMLElement).getByRole("heading", { name: "By status" })).toBeTruthy();
		expect(origin?.querySelector("tr[data-open]")?.textContent).toContain("open");
		// The tile says its own title: the panel beside it does not say it again.
		await within(modal).findByRole("button", { name: "Close" });
		expect(modal.querySelector(".dd-drill-source")).toBeNull();
	});

	it("rests inside the window, the tile and the details side by side in it", async () => {
		show();
		const modal = await openRow();
		const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
		const [left, width] = [px(sheet?.style.left), px(sheet?.style.width)];
		expect(left).toBeGreaterThanOrEqual(24);
		expect(left + width).toBeLessThanOrEqual(WINDOW.width - 24);
		expect(width).toBeGreaterThanOrEqual(TILE.width + 440);
	});

	it("has a place for the step over time under the tile, on the tile's side", async () => {
		show();
		const modal = await openRow();
		const origin = modal.querySelector<HTMLElement>(".dd-drill-origin");
		expect(origin?.lastElementChild?.className).toBe("dd-drill-picture");
		expect(origin?.firstElementChild?.className).toContain("dd-drill-origin-cell");
	});

	it("draws a narrow tile again at the width the details leave, and stays the one size", async () => {
		vi.restoreAllMocks();
		layOut();
		boxes({ ...TILE, width: 400 });
		show();
		const modal = await openRow();
		const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
		expect(px(sheet?.style.width)).toBe(SHEET);
		const origin = modal.querySelector<HTMLElement>(".dd-drill-origin");
		// The details at the most they read well at; the tile has the rest, not its own 400.
		expect(px(origin?.style.inlineSize)).toBe(SHEET - 2 - 720);
		// Not the page's box, so not held to the page's height outright: a tile whose height is its
		// own is as tall as what it draws at this width (the stylesheet says so of its cell), and
		// any other keeps the page's. Given no height at all, a chart that fills its box drew none.
		expect(origin?.querySelector<HTMLElement>(".dd-drill-origin-cell")?.style.blockSize).toBe(
			`var(--dd-cell-height, ${String(TILE.height)}px)`,
		);
	});

	it("takes the page's tile while it is open and gives it back when it closes", async () => {
		show();
		const modal = await openRow();
		const lifted = () =>
			document.querySelector<HTMLElement>(".dd-grid .dd-cell[data-drill-lifted]");
		await waitFor(() => {
			expect(lifted()?.dataset["widget"]).toBe("byStatus");
		});
		expect(modal.dataset).toHaveProperty("shown");
		// The panel's own code comes a moment after the modal: its Close is there once it has.
		fireEvent.click(await within(modal).findByRole("button", { name: "Close" }));
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
		expect(lifted()).toBeNull();
	});

	it("puts focus on what was opened, by name", async () => {
		show();
		const modal = await openRow();
		await waitFor(() => {
			expect(document.activeElement).toBe(within(modal).getByRole("heading", { name: "open" }));
		});
	});
});

describe("the dashboard's drill, opened from a tile that is one number", () => {
	const openNumber = async () => {
		fireEvent.click(await screen.findByRole("button", { name: /^Open 1,234\. Open/u }));
		return screen.findByRole("dialog", { name: "Open tasks" });
	};

	it("is the size it is from any tile, and does not draw the number again: its side holds the step over time alone", async () => {
		show();
		const modal = await openNumber();
		const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
		expect(px(sheet?.style.width)).toBe(SHEET);
		const origin = modal.querySelector<HTMLElement>(".dd-drill-origin");
		expect(origin?.querySelector(".dd-drill-origin-cell")).toBeNull();
		expect(origin?.querySelector(".dd-drill-picture")).not.toBeNull();
		// The details say the number large at their head.
		expect((await within(modal).findByRole("heading", { name: "Open tasks" })).tagName).toBe("H3");
	});

	it("still takes the page's tile while it is open: the modal grows out of it", async () => {
		show();
		await openNumber();
		await waitFor(() => {
			expect(document.querySelectorAll("[data-drill-lifted]")).toHaveLength(1);
		});
	});

	it("says the tile's title once: as the heading, not over it too", async () => {
		show();
		const modal = await openNumber();
		expect(await within(modal).findByRole("heading", { name: "Open tasks" })).toBeTruthy();
		await waitFor(() => {
			expect(modal.querySelector(".dd-drill-source")).toBeNull();
		});
	});
});

describe("the dashboard's drill, with a width a host asks its details to be", () => {
	it("gives the details that width beside the tile, where its own would be wider", async () => {
		vi.restoreAllMocks();
		layOut();
		boxes(TILE, 460);
		show();
		const modal = await openRow();
		const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
		// The tile at its own width, the details at the width asked, and the frame's two pixels.
		expect(px(sheet?.style.width)).toBe(TILE.width + 460 + 2);
	});
});

describe("the dashboard's drill, with less motion asked for", () => {
	it("closes at once, with nothing to wait for", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(prefers-reduced-motion: reduce)",
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		show();
		const modal = await openRow();
		await waitFor(() => {
			expect(modal.dataset).toHaveProperty("shown");
		});
		fireEvent.click(await within(modal).findByRole("button", { name: "Close" }));
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});

/** Whether a move began from a box of its own: the frame's place is among what it animates. */
const fromABox = (frames: unknown) => JSON.stringify(frames).includes('"top"');

describe("the dashboard's drill, opened from a tile scrolled out of the window", () => {
	it("rises where it rests, and does not fly in from under the page", async () => {
		// The same tile, far below the window's foot.
		boxes({ ...TILE, top: WINDOW.height + 400 });
		const moves = vi.spyOn(HTMLElement.prototype, "animate");
		show();
		const modal = await openRow();
		await waitFor(() => {
			expect(modal.dataset).toHaveProperty("shown");
		});
		// The tile is still drawn at its left, at its own width; only the move is another.
		expect(px(modal.querySelector<HTMLElement>(".dd-drill-origin")?.style.inlineSize)).toBe(
			TILE.width,
		);
		expect(moves.mock.calls.length).toBeGreaterThan(0);
		expect(moves.mock.calls.filter(([frames]) => fromABox(frames))).toEqual([]);
	});

	it("grows from its tile's own box when the tile is in the window", async () => {
		const moves = vi.spyOn(HTMLElement.prototype, "animate");
		show();
		const modal = await openRow();
		await waitFor(() => {
			expect(modal.dataset).toHaveProperty("shown");
		});
		expect(moves.mock.calls.filter(([frames]) => fromABox(frames)).length).toBeGreaterThan(0);
	});
});

describe("the dashboard's drill on a phone", () => {
	it("is the screen, with no tile beside the details", async () => {
		vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(390);
		// A phone is what the stylesheet's own question says is one, asked of the window.
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(max-width: 640px)",
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		show();
		const modal = await openRow();
		expect(modal.querySelector(".dd-drill-origin")).toBeNull();
		const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
		expect([px(sheet?.style.left), px(sheet?.style.width)]).toEqual([0, 390]);
		// With no tile beside it, the panel's head says which tile the drill is of.
		await waitFor(() => {
			expect(modal.querySelector(".dd-drill-source")?.textContent).toBe("By status");
		});
	});
});
