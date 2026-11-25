import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

// The test page lays nothing out: every box is empty, and the window has no width. So the
// modal is given a window and its tile a box, as a browser would give them, to see what it
// holds when it opens from a tile in view.

const WINDOW = { width: 1440, height: 900 };
const TILE = { left: 600, top: 200, width: 500, height: 300 };

function layOut() {
	vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(WINDOW.width);
	vi.stubGlobal("innerWidth", WINDOW.width);
	vi.stubGlobal("innerHeight", WINDOW.height);
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box(
		this: HTMLElement,
	) {
		const at = this.classList.contains("dd-tile") ? TILE : { left: 0, top: 0, width: 0, height: 0 };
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

describe("the dashboard's drill on a phone", () => {
	it("is the screen, with no tile beside the details", async () => {
		vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(390);
		show();
		const modal = await openRow();
		expect(modal.querySelector(".dd-drill-origin")).toBeNull();
		const sheet = modal.querySelector<HTMLElement>(".dd-drill-sheet");
		expect([px(sheet?.style.left), px(sheet?.style.width)]).toEqual([0, 390]);
	});
});
