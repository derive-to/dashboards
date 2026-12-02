import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

// The test page lays nothing out: every box is empty, and the window has no width. So the
// modal is given a window and its tile a box, as a browser would give them, to see what it
// holds when it opens from a tile in view.

const WINDOW = { width: 1440, height: 900 };
const TILE = { left: 600, top: 200, width: 700, height: 300 };

const NOWHERE = { left: 0, top: 0, width: 0, height: 0 };

/** The box of an element in these tests: a tile's, the width a host asks the column to be, or none. */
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

const show = (client: DashboardsClient = fakeClient([])) =>
	render(
		<DashboardsProvider client={client} locale="en-US">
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

/** The sheet's box as the modal wrote it. */
const sheetOf = (modal: HTMLElement) => {
	const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
	return [sheet?.style.left, sheet?.style.top, sheet?.style.width, sheet?.style.height].map((at) =>
		px(at),
	);
};

describe("the dashboard's drill, opened from a tile in view", () => {
	it("is one column, as wide as the details read best, centred, its top edge where a full-height sheet's is", async () => {
		show();
		const modal = await openRow();
		const [left, top, width] = sheetOf(modal);
		expect([left, top, width]).toEqual([(WINDOW.width - 722) / 2, (WINDOW.height - 780) / 2, 722]);
		expect(modal.querySelector(".dd-drill-inside > .dd-drill-detail")).not.toBeNull();
	});

	it("draws nothing over the one row of a table: one mark says nothing of the others, and the top row names the tile", async () => {
		show();
		const modal = await openRow();
		await within(modal).findByRole("heading", { name: "open" });
		expect(modal.querySelector(".dd-drill-ontop")).toBeNull();
		expect(modal.querySelector(".dd-drill-head .dd-drill-source")?.textContent).toBe("By status");
	});

	it("opens at full height and settles once its move has ended and its answer has landed", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(prefers-reduced-motion: reduce)",
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		const client = fakeClient([]);
		const answer = Promise.withResolvers<void>();
		show({
			...client,
			drill: async (body) => {
				await answer.promise;
				return client.drill(body);
			},
		});
		const modal = await openRow();
		expect(sheetOf(modal)[3]).toBe(780);
		answer.resolve();
		await within(modal).findByRole("heading", { name: "open" });
		// Nothing is laid out on this page: what the column holds is no height, and the sheet
		// rests at its least, its top edge where it was.
		await waitFor(() => {
			expect(sheetOf(modal)[3]).toBe(400);
		});
		expect(sheetOf(modal)[1]).toBe((WINDOW.height - 780) / 2);
		expect(modal.dataset).toHaveProperty("settled");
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

	it("is the size it is from any tile, with nothing on top, its name the tile's title", async () => {
		show();
		const modal = await openNumber();
		expect(sheetOf(modal)[2]).toBe(722);
		expect((await within(modal).findByRole("heading", { name: "Open tasks" })).tagName).toBe("H3");
		expect(modal.querySelector(".dd-drill-ontop")).toBeNull();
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

describe("the dashboard's drill, with a width a host asks its column to be", () => {
	it("makes the column that wide, centred", async () => {
		vi.restoreAllMocks();
		layOut();
		boxes(TILE, 480);
		show();
		const modal = await openRow();
		const [left, , width] = sheetOf(modal);
		expect([left, width]).toEqual([(WINDOW.width - 482) / 2, 482]);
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
	it("is the screen, the top row naming the tile", async () => {
		vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(390);
		// A phone is what the stylesheet's own question says is one, asked of the window.
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(max-width: 640px)",
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		show();
		const modal = await openRow();
		const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
		expect([px(sheet?.style.left), px(sheet?.style.width)]).toEqual([0, 390]);
		await waitFor(() => {
			expect(modal.querySelector(".dd-drill-source")?.textContent).toBe("By status");
		});
	});
});
