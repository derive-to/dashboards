import {
	columnChart,
	type HoverItem,
	type HoverStop,
	lineChart,
	measure,
	pairKey,
	type Scene,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Chart } from "../src/index";
import { draw, ranked, SCENE } from "./scenes";

afterEach(cleanup);

const layers = (container: HTMLElement) => container.querySelectorAll("svg.dd-c-layer").length;
const veils = (container: HTMLElement) => container.querySelectorAll("svg.dd-c-veil").length;
const tip = (container: HTMLElement) => container.querySelector(".dd-c-tip")?.textContent;
const held = (title: string) => (stop: HoverStop, _item: HoverItem) => stop.title === title;

describe("a chart with a value held", () => {
	it("keeps that value's stop lit, with no tooltip and nothing said", () => {
		const { container } = render(<Chart draw={draw} width={200} height={100} held={held("Feb")} />);
		expect(layers(container)).toBe(1);
		expect(tip(container)).toBeUndefined();
		expect(container.querySelector("[aria-live]")?.textContent).toBe("");
	});

	it("lights nothing where no value of it is held", () => {
		const none = render(<Chart draw={draw} width={200} height={100} />);
		expect(layers(none.container)).toBe(0);
		cleanup();
		const other = render(<Chart draw={draw} width={200} height={100} held={held("Not a month")} />);
		expect(layers(other.container)).toBe(0);
	});

	it("gives way to the stop a key lights, and comes back when that one is cleared", () => {
		const { container } = render(<Chart draw={draw} width={200} height={100} held={held("Feb")} />);
		fireEvent.keyDown(screen.getByRole("group"), { key: "ArrowRight" });
		// One stop is lit at a time: the one the reader is on, with its tooltip.
		expect(layers(container)).toBe(1);
		expect(tip(container)).toBe(`${String(SCENE.hover?.stops[0]?.title)}Signups120`);
		fireEvent.keyDown(screen.getByRole("group"), { key: "Escape" });
		expect(layers(container)).toBe(1);
		expect(tip(container)).toBeUndefined();
	});

	it("fades nothing for a value along a line: its own mark is what is lit", () => {
		const { container } = render(<Chart draw={draw} width={200} height={100} held={held("Feb")} />);
		expect(veils(container)).toBe(0);
	});
});

/** Ranked bars whose rows each name the band they light. */
const banded = () => {
	const scene = ranked();
	const stops = (scene.hover?.stops ?? []).map((stop) => ({
		...stop,
		band: { x: 0, y: stop.y - 8, width: scene.width, height: 16 },
	}));
	return { ...scene, hover: { snap: "y" as const, stops } };
};
const BANDED = banded();
const drawBanded = () => BANDED;

describe("a chart of bars with a row held", () => {
	it("fades the other rows' marks, and keeps them faded while a key lights another row", () => {
		const { container } = render(
			<Chart draw={drawBanded} width={200} height={100} held={held("open")} />,
		);
		// The veil and the held row's soft box.
		expect(veils(container)).toBe(1);
		expect(layers(container)).toBe(2);
		const clear = container.querySelector("svg.dd-c-veil path")?.getAttribute("d");
		// The held row is the second: what the veil leaves clear starts at its band, not the first's.
		expect(clear).toContain(`M${String(BANDED.plot.x)} 22V`);
		fireEvent.keyDown(screen.getByRole("group"), { key: "ArrowDown" });
		// The reader is on another row now: its box is the one drawn, and the held row stays the one in full.
		expect(veils(container)).toBe(1);
		expect(layers(container)).toBe(2);
		expect(tip(container)).toBeDefined();
	});
});

const seats = measure("Seats", { whole: true });
const TWO: TimeTable = {
	x: timeBuckets("2026-01-01", { grain: "month", count: 3 }),
	series: [
		{ key: "core", label: "Core", measure: seats, values: [10, 20, 30] },
		{ key: "plus", label: "Plus", measure: seats, values: [5, 15, 25] },
	],
};
const ROOM = { width: 300, height: 200, measure: tableMeasure, locale: "en-US" };
const STACKED = columnChart(TWO, { arrange: "stacked" }, ROOM);
const LINES = lineChart(TWO, {}, ROOM);

/** The second stop of a scene: February. */
const february = (scene: Scene) => scene.hover?.stops[1];

/** Holds Plus in February, and nothing else. */
const plusInFebruary = (scene: Scene) => (stop: HoverStop, item: HoverItem) =>
	stop.key === february(scene)?.key && item.key === "plus";

/** The bar of a key in a scene, or a box of nothing where there is none. */
const barOf = (scene: Scene, key: string) =>
	scene.nodes
		.flatMap((node) => (node.kind === "group" ? node.children : [node]))
		.flatMap((node) => (node.kind === "rect" && node.key === key ? [node] : []))
		.at(0) ?? { x: 0, y: 0, width: 0, height: 0 };

/** A bar's box as a veil's path leaves it clear. */
function holeOf(scene: Scene, key: string) {
	const bar = barOf(scene, key);
	const right = bar.x + bar.width;
	const bottom = bar.y + bar.height;
	return `M${String(bar.x)} ${String(bar.y)}V${String(bottom)}H${String(right)}V${String(bar.y)}Z`;
}

/** What a chart's veil is written with; nothing where it wears none. */
const veilOf = (container: HTMLElement) =>
	container.querySelector("svg.dd-c-veil path")?.getAttribute("d") ?? "";

describe("a chart", () => {
	it("tells a caller the scene it drew", () => {
		const scenes: Scene[] = [];
		const told = (scene: Scene) => {
			scenes.push(scene);
		};
		render(<Chart draw={() => STACKED} width={300} height={200} onScene={told} />);
		expect(scenes).toEqual([STACKED]);
	});
});

describe("a chart with one of a stop's several values held", () => {
	it("keeps only that part of a stacked column at full strength", () => {
		const { container } = render(
			<Chart draw={() => STACKED} width={300} height={200} held={plusInFebruary(STACKED)} />,
		);
		const veil = veilOf(container);
		const key = pairKey("plus", String(february(STACKED)?.key));
		expect(veil.endsWith(holeOf(STACKED, key))).toBe(true);
		// The plot, and one box left out of it: the part held, not the column's whole band.
		expect(veil.match(/M/gu)).toHaveLength(2);
	});

	it("lights only that line's value where lines cross a stop", () => {
		const { container } = render(
			<Chart draw={() => LINES} width={300} height={200} held={plusInFebruary(LINES)} />,
		);
		expect(container.querySelectorAll("svg.dd-c-layer circle")).toHaveLength(1);
	});
});
