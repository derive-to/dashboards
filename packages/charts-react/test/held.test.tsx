import type { HoverItem, HoverStop } from "@derive-to/dashboards-charts";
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
