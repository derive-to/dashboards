import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

// The grid is 1200px wide as drawn, so a grid column is 100px and a row 72px.
const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
beforeAll(() => {
	Object.defineProperty(HTMLElement.prototype, "clientWidth", {
		configurable: true,
		get: () => 1200,
	});
});
afterAll(() => {
	if (width !== undefined) Object.defineProperty(HTMLElement.prototype, "clientWidth", width);
});

/** The dashboard in a draft, and how many times React committed a drawing of it. */
async function editing() {
	const fake = draftClient();
	const commits = { n: 0 };
	render(
		<Profiler
			id="board"
			onRender={() => {
				commits.n += 1;
			}}
		>
			<DashboardsProvider client={fake.client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>
		</Profiler>,
	);
	fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
	await screen.findByRole("button", { name: "Move Revenue" });
	return { ...fake, commits };
}

const cellOf = (title: string) => screen.getByRole("heading", { name: title }).closest(".dd-cell");
const idle = () => !screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled");

describe("dragging a tile", () => {
	it("outlines where it lands, draws nothing new inside one cell, and sends one move", async () => {
		const { applied, commits } = await editing();
		const grip = screen.getByRole("button", { name: "Move Revenue" });
		const others = () =>
			[cellOf("Open tasks"), cellOf("By status")].map((c) => c?.getAttribute("style"));
		const before = others();
		fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
		fireEvent.pointerMove(grip, { pointerId: 1, clientX: 210, clientY: 0 });
		const drop = document.querySelector<HTMLElement>(".dd-drop");
		expect(drop?.style.getPropertyValue("--dd-at-column")).toBe("3 / span 4");
		// The tile follows the pointer from where it started; the tiles around it stay put.
		expect(cellOf("Revenue")?.getAttribute("style")).toContain("1 / span 4");
		expect(others()).toEqual(before);
		const drawn = commits.n;
		fireEvent.pointerMove(grip, { pointerId: 1, clientX: 240, clientY: 20 });
		expect(commits.n).toBe(drawn);
		fireEvent.pointerUp(grip, { pointerId: 1, clientX: 240, clientY: 20 });
		await expect.poll(() => applied.length).toBe(1);
		expect(applied[0]).toMatchObject([
			{ type: "widget.move", id: "revenue", at: { x: 2, y: 2, w: 4, h: 2 } },
		]);
		await expect.poll(() => document.querySelector(".dd-drop")).toBeNull();
	});
});

/**
 * Every tile drawn 150px to a row, down from the grid's top, where a page not laid out takes a
 * row for 72; anything that is not a tile is at the top, with no height.
 */
function drawnAt(this: HTMLElement): DOMRect {
	const [, from = "1", rows = "0"] =
		/^(\d+) \/ span (\d+)$/u.exec(this.style.getPropertyValue("--dd-at-row")) ?? [];
	return new DOMRect(0, (Number(from) - 1) * 150, 400, Number(rows) * 150);
}

describe("a drag on rows as tall as their tiles", () => {
	it("is measured against the rows as drawn: a corner pulled down by a row of its tile's adds one row", async () => {
		const { applied } = await editing();
		const drawn = vi
			.spyOn(HTMLElement.prototype, "getBoundingClientRect")
			.mockImplementation(drawnAt);
		const corner = screen.getByRole("button", { name: "Resize Revenue" });
		const grid = document.querySelector<HTMLElement>(".dd-grid");
		fireEvent.pointerDown(corner, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
		// The rows keep the heights they are drawn at for as long as the drag lasts.
		expect(grid?.style.gridTemplateRows).toBe("150px 150px 150px 150px");
		expect(grid?.dataset["arranging"]).toBe("");
		fireEvent.pointerMove(corner, { pointerId: 1, clientX: 0, clientY: 160 });
		fireEvent.pointerUp(corner, { pointerId: 1, clientX: 0, clientY: 160 });
		expect(grid?.style.gridTemplateRows).toBe("");
		expect(grid?.dataset["arranging"]).toBeUndefined();
		drawn.mockRestore();
		await expect.poll(() => applied.length).toBe(1);
		expect(applied[0]).toMatchObject([{ id: "revenue", at: { x: 0, y: 2, w: 4, h: 3 } }]);
	});
});

describe("a drag the browser lets go of", () => {
	it("drops the tile where the pointer last was", async () => {
		const { applied } = await editing();
		const grip = screen.getByRole("button", { name: "Move Revenue" });
		fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
		fireEvent.pointerMove(grip, { pointerId: 1, clientX: 110, clientY: 0 });
		fireEvent.lostPointerCapture(grip, { pointerId: 1 });
		await expect.poll(() => applied.length).toBe(1);
		expect(applied[0]).toMatchObject([{ id: "revenue", at: { x: 1, y: 2 } }]);
	});
});

describe("a moved or resized tile", () => {
	it("says Moved, Resized, or Moved and resized, on the tile and when undone", async () => {
		await editing();
		const badge = (title: string) => cellOf(title)?.querySelector(".dd-mark")?.textContent;
		fireEvent.keyDown(screen.getByRole("button", { name: "Move Revenue" }), { key: "ArrowRight" });
		await expect.poll(() => badge("Revenue")).toBe("Moved");
		await expect.poll(idle).toBe(true);
		fireEvent.keyDown(screen.getByRole("button", { name: "Resize Open tasks" }), {
			key: "ArrowDown",
			shiftKey: true,
		});
		await expect.poll(() => badge("Open tasks")).toBe("Resized");
		await expect.poll(idle).toBe(true);
		fireEvent.keyDown(screen.getByRole("button", { name: "Resize Revenue" }), {
			key: "ArrowDown",
			shiftKey: true,
		});
		await expect.poll(() => badge("Revenue")).toBe("Moved and resized");
		await expect.poll(idle).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		await screen.findByText("Undid: resized “Revenue”");
	});
});

describe("a removed tile", () => {
	it("leaves a gap in its row, and stays hatched after the row's tiles slide left", async () => {
		await editing();
		fireEvent.click(screen.getByRole("button", { name: "Remove Open tasks" }));
		const ghost = () => document.querySelector<HTMLElement>(".dd-ghost");
		await expect.poll(() => ghost()?.textContent).toContain("Open tasks");
		// Nothing else moved: By status keeps its place in row one, Revenue its row.
		expect(cellOf("By status")?.getAttribute("style")).toContain("5 / span 8");
		await expect.poll(idle).toBe(true);
		// The only Pull tiles left is the one on the hatched tile, which covers the gap it left.
		const pull = screen.getByRole("button", { name: "Pull tiles left" });
		expect(ghost()?.contains(pull)).toBe(true);
		fireEvent.click(pull);
		await expect.poll(() => cellOf("By status")?.getAttribute("style")).toContain("1 / span 8");
		expect(cellOf("Revenue")?.getAttribute("style")).toContain("--dd-at-row: 3 / span 2");
		// The removed tile is drawn under the tiles now that one took its place.
		expect(ghost()?.getAttribute("style")).toContain("--dd-at-row: 5 / span 2");
	});
});
