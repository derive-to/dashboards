import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { BarTile, D3_RENDERERS, LineTile } from "../src/index";
import { byStatus, fakeDrill, stubResizeObserver, tileProps, weekly } from "./answers";

beforeAll(() => {
	stubResizeObserver(480, 240);
});
afterEach(cleanup);

const summary = () => screen.getByRole("group").getAttribute("aria-label");
const bars = (container: HTMLElement) =>
	container.querySelectorAll('.dd-c-picture [data-part="bar"]').length;

describe("the tiles", () => {
	it("draw columns for bars over time, and lines for a line over time", () => {
		const { container } = render(<BarTile {...tileProps(weekly, "bar")} />);
		expect(summary()).toMatch(/^Column chart/u);
		expect(bars(container)).toBe(2);
		cleanup();
		render(<LineTile {...tileProps(weekly, "line")} />);
		expect(summary()).toMatch(/^Line chart/u);
	});

	it("draw ranked bars by category, the largest first", () => {
		render(<BarTile {...tileProps(byStatus, "bar")} />);
		expect(summary()).toMatch(/^Bar chart/u);
		const rows = [...screen.getByRole("table").querySelectorAll("tbody th")];
		expect(rows.map((row) => row.textContent)).toEqual(["done", "open", "blocked", "Other"]);
	});

	it("open the row behind the bar the keyboard selects", () => {
		const drill = fakeDrill();
		render(<BarTile {...tileProps(byStatus, "bar", drill)} />);
		fireEvent.keyDown(screen.getByRole("group"), { key: "ArrowDown" });
		fireEvent.keyDown(screen.getByRole("group"), { key: "Enter" });
		fireEvent.keyDown(screen.getByRole("group"), { key: "End" });
		fireEvent.keyDown(screen.getByRole("group"), { key: " " });
		expect(drill.opened).toEqual([
			[1, "m1"],
			[3, "m1"],
		]);
	});

	it("register by widget kind", () => {
		expect(D3_RENDERERS).toEqual({ line: LineTile, bar: BarTile });
	});
});
