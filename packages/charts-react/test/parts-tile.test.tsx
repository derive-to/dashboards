import { type HoverStop, partsChart, type Scene } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, assert, beforeAll, describe, expect, it } from "vitest";
import { answerRows, BarTile, CHARTS_RENDERERS, PartsTile } from "../src/index";
import { selectOf } from "../src/tiles";
import {
	answer,
	HOURS,
	openOf,
	planOf,
	STATUS,
	sealedProps,
	TASKS,
	tileEnv,
	tileProps,
} from "./answer-parts";
import {
	byStatus,
	byStatusAndPriority,
	doneByStatusAndPriority,
	manyStatuses,
	tasksAndHoursByStatus,
	weekly,
} from "./answers";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The parts tile: a field's values as the parts of one bar, sized by a value that adds up. What
// it draws of each shape of answer it takes, what it does with one it cannot read as parts, its
// one display option, and which row a click on a part opens.

const SIZE = { width: 480, height: 200 };
const ENV = tileEnv(SIZE);

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

/** A parts tile's props for an answer, with the widget's display options and a drill. */
function partsProps(of: TileAnswer, display: Record<string, unknown> = {}) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "parts", drill),
		drill,
		widget: { kind: "parts", title: "Tasks", queries: {}, display },
	};
}

/**
 * What a parts tile draws of an answer: its kind, its words, and the row each part opens. A
 * part's values (its amount, its share) all open that one row, or each says what it opens.
 */
function drawnBy(of: TileAnswer, display: Record<string, unknown> = {}) {
	const plan = planOf(partsProps(of, display), "parts");
	if (!plan) throw new Error("Missing parts tile plan");
	const scene = plan.draw(ENV);
	const stops = scene.hover?.stops ?? [];
	const opened = (stop: HoverStop) => {
		const rows = stop.items.map((item) => openOf(plan, stop, item));
		const [first] = rows;
		return rows.every((row) => JSON.stringify(row) === JSON.stringify(first)) ? [first] : rows;
	};
	return {
		drew: plan.drew,
		summary: scene.summary,
		footnote: scene.footnote,
		opens: stops.map((stop) => [stop.title, ...opened(stop)]),
		notDrawn: plan.notDrawn,
		empty: plan.empty,
	};
}

/** Whether each part offers to open, under a tile's drill: some value of it is selectable. */
function offered(props: TileRendererProps) {
	const plan = planOf(props, "parts");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return stops.map((stop) => [
		stop.title,
		stop.items.some((item) => selectable?.(stop, item) === true),
	]);
}

/** The fill of each part's segment of the bar, Other's among them. */
const fillsOf = (scene: Scene | undefined) =>
	(scene?.nodes ?? []).flatMap((node) =>
		node.kind === "rect" && node.part === "bar" ? [node.fill] : [],
	);

/** The title of each part, in the order the bar draws them. */
const titlesOf = (scene: Scene | undefined) =>
	(scene?.hover?.stops ?? []).map((stop) => stop.title);

/** How a tile's chart box says what sizes it: `content` when it is as tall as its chart asks. */
const fitOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".dd-chart")?.dataset.fit;

describe("a parts tile", () => {
	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.parts).toBe(PartsTile);
	});

	it("draws a field's values as the parts of a value that adds up, largest first, Other last", () => {
		const { drew, summary, opens, notDrawn, empty } = drawnBy(byStatus);
		expect([drew, notDrawn, empty]).toEqual(["parts", [], false]);
		expect(summary).toContain("Tasks");
		// A part opens its own row, with the value it is of; Other is a row the answer's limit made.
		expect(opens).toEqual([
			["done", { row: 1, entry: "m1" }],
			["open", { row: 0, entry: "m1" }],
			["Other", { row: 3, entry: "m1" }],
		]);
	});

	it("paints a part the widget colours itself in that colour, and the others from the palette", () => {
		const fills = (display: Record<string, unknown>) => {
			const { container, unmount } = render(<PartsTile {...partsProps(byStatus, display)} />);
			const drawn = [...container.querySelectorAll(".dd-chart-picture [fill]")].map((mark) =>
				mark.getAttribute("fill"),
			);
			unmount();
			return drawn;
		};
		const own = fills({ colors: { open: "#00aa00" } });
		expect(own).toContain("#00aa00");
		expect(fills({})).not.toContain("#00aa00");
		expect(own.filter((fill) => fill !== "#00aa00")).toEqual(
			fills({}).filter((_, at) => own[at] !== "#00aa00"),
		);
	});

	it("opens a part's row on a click, as the drill is asked to", () => {
		const props = partsProps(byStatus);
		const scene = planOf(props, "parts")?.draw(ENV);
		const done = scene?.hover?.stops.find((stop) => stop.title === "done")?.items[0];
		render(<PartsTile {...props} />);
		const chart = screen.getByRole("group");
		fireEvent.click(chart, { clientX: done?.x, clientY: done?.y });
		expect(props.drill.opened).toEqual([[1, "m1"]]);
	});

	it("offers to open a part only where its row opens: never one the server sealed closed", () => {
		expect(offered(sealedProps(byStatus, "parts", 1))).toEqual([
			["done", false],
			["open", true],
			["Other", true],
		]);
	});

	it("adds up a second field's values in each part, which stands for many rows and opens nothing", () => {
		const { drew, opens } = drawnBy(byStatusAndPriority);
		expect(drew).toBe("parts");
		expect(opens).toEqual([
			["open", undefined],
			["done", undefined],
		]);
		expect(offered(partsProps(byStatusAndPriority))).toEqual([
			["open", false],
			["done", false],
		]);
	});

	it("draws more parts than the palette has colours, folding the smallest into Other", () => {
		const plan = planOf(partsProps(manyStatuses), "parts");
		const scene = plan?.draw(ENV);
		const titles = titlesOf(scene);
		expect(plan?.drew).toBe("parts");
		expect(titles.slice(0, 3)).toEqual(["status 0", "status 1", "status 2"]);
		expect(titles.at(-1)).toBe("Other (24)");
		// Every part drawn keeps a colour of its own while the palette lasts, and Other its grey.
		const fills = fillsOf(scene);
		expect(fills.length).toBe(titles.length);
		expect(new Set(fills).size).toBe(fills.length);
	});

	it("offers no single-row drill when named categories are folded into the query remainder", () => {
		const rows = [
			...Array.from({ length: 8 }, (_, i) => [`Region ${String(i)}`, 100 - i * 10]),
			[{ mark: "other" as const }, 20],
		];
		const given = answer([STATUS, TASKS], rows);
		const plan = planOf(partsProps(given), "parts");
		const stop = plan?.draw(ENV).hover?.stops.at(-1);
		expect(stop?.combined).toBe(true);
		assert.isDefined(stop);
		expect(plan?.rowAt?.(stop)).toBeUndefined();
	});

	it("draws the first of several values and names the others under the bar", () => {
		const { drew, notDrawn } = drawnBy(tasksAndHoursByStatus);
		expect([drew, notDrawn]).toEqual(["parts", ["Hours"]]);
		const { container } = render(<PartsTile {...partsProps(tasksAndHoursByStatus)} />);
		expect(container.querySelector(".dd-chart-note")?.textContent).toBe(
			ENGLISH.notDrawn(["Hours"]),
		);
	});

	it("says a value that does not add up has no whole, where the bar would be, and opens nothing", () => {
		const { drew, opens, summary } = drawnBy(doneByStatusAndPriority);
		expect([drew, opens]).toEqual(["parts", []]);
		expect(summary).toMatch(/add up/u);
	});

	it("draws an answer over time as columns over time, and says a parts bar has no time axis", () => {
		const { drew, opens, footnote } = drawnBy(weekly);
		expect(drew).toBe("bar");
		expect(opens.length).toBe(2);
		expect(footnote).toBe("A parts bar has no time axis: it splits the whole period.");
	});

	it("draws values with no field to group by as bars, as a bar tile does, and says it needs one", () => {
		const { drew, footnote } = drawnBy(answer([TASKS, HOURS], [[4, 10]]));
		expect(drew).toBe("bar");
		expect(footnote).toBe(
			"A parts bar needs a field to group by: one part for each of its values.",
		);
	});

	it("says it has no data when no part has a value, and draws no chart", () => {
		const none = answer(
			[STATUS, TASKS],
			[
				["open", null],
				["done", null],
			],
		);
		expect(drawnBy(none).empty).toBe(true);
		const { container } = render(<PartsTile {...partsProps(none)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
	});

	it("names its parts under the bar when the widget asks (display.namesUnder)", () => {
		const read = answerRows({ answer: byStatus, locale: "en-US", messages: ENGLISH });
		const under = planOf(partsProps(byStatus, { namesUnder: true }), "parts")?.draw(ENV);
		const over = planOf(partsProps(byStatus), "parts")?.draw(ENV);
		const asked = { measure: read.measure, sort: "value" as const };
		expect(under).toEqual(partsChart(read.rows, { ...asked, names: "under" }, ENV));
		expect(over).toEqual(partsChart(read.rows, { ...asked, names: "over" }, ENV));
		expect(under).not.toEqual(over);
	});

	it("is as tall as its bar and names ask, on a dashboard that sizes tiles by what they hold", () => {
		const { container } = render(<PartsTile {...partsProps(byStatus)} fit />);
		expect(fitOf(container)).toBe("content");
		cleanup();
		expect(fitOf(render(<PartsTile {...partsProps(byStatus)} />).container)).toBeUndefined();
	});

	it("names its picture to a screen reader as a parts bar", () => {
		const { container } = render(<PartsTile {...partsProps(byStatus)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Tasks", kind: "parts", points: 4 }),
		);
	});
});

describe("what a chart says under itself (`Scene.footnote`)", () => {
	// One path for every kind: `<Chart>` writes it under the stage, so a tile adds nothing for it.
	it("is shown under the tile's picture, as the bar tile names its ticks", () => {
		const props = tileProps(tasksAndHoursByStatus, "bar");
		const display = { against: "m2" };
		const widget = { kind: "bar", title: "Tasks", queries: {}, display };
		const said = planOf({ ...props, widget }, "bar")?.draw(ENV).footnote;
		const { container } = render(<BarTile {...props} widget={widget} />);
		const notes = [...container.querySelectorAll(".dd-c-stage ~ .dd-chart-note")];
		expect(said).toBeDefined();
		expect(notes.map((note) => note.textContent)).toEqual([said]);
	});
});
