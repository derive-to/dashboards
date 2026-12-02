import type { HoverItem, HoverStop } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BarTile, Chart, LineTile } from "../src/index";
import { tileProps } from "./answer-parts";
import { byStatus, weeklyByStatus, weeklyTasksAndHours } from "./answers";
import { draw, SCENE } from "./scenes";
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

function clickLabel(container: HTMLElement) {
	const label = container.querySelector('[data-part="end-label"]');
	if (!label) throw new Error("Expected a visible series end label");
	fireEvent.click(label.querySelector("tspan") ?? label);
}

it("retains point selection on a standalone line when the host supplies no series action", () => {
	const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
	const { container } = render(
		<Chart
			width={200}
			height={100}
			draw={() => ({
				...SCENE,
				nodes: [
					{
						kind: "text",
						part: "end-label",
						key: "s",
						x: 180,
						y: 40,
						text: "Signups",
						size: 12,
						fill: "--dd-ink",
					},
				],
			})}
			onSelect={onSelect}
		/>,
	);
	clickLabel(container);
	expect(onSelect).toHaveBeenCalledTimes(1);
});

describe("a tile", () => {
	it.each([
		["openAll", weeklyTasksAndHours],
		["openSeries", weeklyByStatus],
	] as const)("opens the %s line's label over the entire period", (kind, answer) => {
		const drill = { ...fakeDrill(), openAll: vi.fn<() => void>(), openSeries: vi.fn<() => void>() };
		const { container } = render(<LineTile {...tileProps(answer, "line", drill)} />);
		clickLabel(container);
		expect(drill[kind]).toHaveBeenCalledTimes(1);
		expect(drill.opened).toEqual([]);
	});

	it("opens the chosen series over the whole period by keyboard", () => {
		const drill = { ...fakeDrill(), openSeries: vi.fn<(key: string, entry: string) => void>() };
		render(<LineTile {...tileProps(weeklyByStatus, "line", drill)} />);
		fireEvent.keyDown(group(), { key: "Home" });
		fireEvent.keyDown(group(), { key: "Enter", shiftKey: true });
		expect(drill.openSeries).toHaveBeenCalledTimes(1);
		expect(drill.opened).toEqual([]);
	});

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
