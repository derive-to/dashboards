import type { Scene } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SceneTable } from "../src/Reader";
import { SCENE } from "./scenes";

afterEach(cleanup);

function allData(rows: number, cols: number): Scene {
	const columns = Array.from({ length: cols }, (_, i) => ({
		key: String(i),
		label: `Series ${i}`,
	}));
	const stops = Array.from({ length: rows }, (_, r) => ({
		key: String(r),
		title: `Day ${r}`,
		x: r,
		y: 0,
		items: columns.map((column, i) => ({
			...column,
			value: String(r * cols + i),
			color: "--dd-series-1",
			x: r,
			y: i,
		})),
	}));
	return { ...SCENE, hover: { snap: "x", columns, stops } };
}

describe("a dense chart's reader table", () => {
	it.each([
		[601, 5, 7],
		[4, 600, 19],
	])("can read every one of %i rows and %i columns, in bounded pages", (rows, cols, pages) => {
		const scene = allData(rows, cols);
		const { container } = render(<SceneTable scene={scene} caption="Demand" />);
		const read = new Set<string | null>();
		const next = screen.getByRole("button", { name: "Next page" });
		const previous = screen.getByRole("button", { name: "Previous page" });
		expect(previous.getAttribute("aria-disabled")).toBe("true");
		for (let i = 0; i < pages; i++) {
			const shown = [...container.querySelectorAll("tbody td")];
			expect(shown.length).toBeLessThanOrEqual(512);
			for (const cell of shown) read.add(cell.textContent);

			fireEvent.click(next);
		}
		expect(read.size).toBe(rows * cols);
		expect(read.has(String(rows * cols - 1))).toBe(true);
		fireEvent.click(previous);
		expect(next.getAttribute("aria-disabled")).toBe("false");
	});
});
