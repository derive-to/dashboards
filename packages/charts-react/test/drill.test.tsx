import type { HoverItem, HoverStop } from "@derive-to/dashboards-charts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BarTile, Chart } from "../src/index";
import { tileProps } from "./answer-parts";
import { byStatus } from "./answers";
import { draw } from "./scenes";
import { fakeDrill, stubResizeObserver } from "./stubs";

// What a chart says of opening its values as a whole: it is marked drillable, as the theme marks
// a chart, and described by how to move through what opens, only when some value of it opens.
// With nothing to open, a screen reader is told of nothing to open, as on the Recharts tiles.

beforeAll(() => {
	stubResizeObserver(480, 240);
});
afterEach(cleanup);

const group = () => screen.getByRole("group");
/** What the chart is described by, and whether it is marked drillable. */
const told = () => {
	const described = group().getAttribute("aria-describedby");
	return {
		described: document.querySelector(`[id="${String(described)}"]`)?.textContent,
		drillable: group().dataset.drillable,
	};
};

describe("a chart", () => {
	it.each([
		["nothing opens", () => false, undefined, "false"],
		["a value opens", (stop: HoverStop) => stop.key === "Mar", "Arrow keys move", "true"],
	])("is described by its instruction only when a value opens: %s", (_case, opens, said, mark) => {
		render(
			<Chart
				draw={draw}
				width={200}
				height={100}
				onSelect={vi.fn<(stop: HoverStop, item: HoverItem) => void>()}
				selectable={opens}
				instruction="Arrow keys move"
			/>,
		);
		expect(told()).toEqual({ described: said, drillable: mark });
	});
});

describe("a tile", () => {
	it("with a drill that opens no value is described by nothing and not marked drillable", () => {
		// oxlint-disable-next-line unicorn/no-useless-undefined -- a drill's props are undefined for a value that does not open
		const drill = { ...fakeDrill(), props: () => undefined };
		render(<BarTile {...tileProps(byStatus, "bar", drill)} />);
		expect(told()).toEqual({ described: undefined, drillable: "false" });
		expect(group().hasAttribute("aria-describedby")).toBe(false);
	});

	it("says the order it reads its marks in: bars ranked by value, whatever order the answer came in", () => {
		const orders: unknown[][] = [];
		const drill = {
			...fakeDrill(),
			order: (marks: readonly { row: unknown }[]) => {
				orders.push(marks.map((mark) => mark.row));
			},
		};
		render(<BarTile {...tileProps(byStatus, "bar", drill)} />);
		// The answer came open, done, blocked, Other: the picture reads done, open, Other, and has
		// no mark for blocked, which has no value.
		expect(orders.at(-1)).toEqual([1, 0, 3]);
	});
});
