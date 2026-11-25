import { afterEach, describe, expect, it } from "vitest";
import { BarTile, LineTile } from "../src/index";
import { draw, monthly, recordingDrill } from "./draw";

// While a drill of the tile is open (`drill.isOpen`), the mark it started from is the one at
// full strength: the dashboard draws the tile again beside what is behind that mark, and the
// reader keeps sight of which mark that is.

let drawn: ReturnType<typeof draw> | undefined;
afterEach(() => {
	drawn?.done();
	drawn = undefined;
});

const bars = () => [...(drawn?.host.querySelectorAll(".recharts-bar-rectangle path") ?? [])];
const strengths = () => bars().map((bar) => bar.getAttribute("opacity"));

/** A drill open from October, the second row. */
const fromOctober = () => ({ ...recordingDrill(), isOpen: (row: unknown) => row === 1 });

describe("a Recharts tile whose drill is open", () => {
	it("fades back every bar but the one the drill started from", () => {
		drawn = draw(BarTile, { answer: monthly, drill: fromOctober() });
		expect(strengths()).toEqual(["0.6", null, "0.6"]);
	});

	it("fades no bar while no drill of the tile is open, or where it started from no bar here", () => {
		drawn = draw(BarTile, { answer: monthly, drill: recordingDrill() });
		expect(strengths()).toEqual([null, null, null]);
		drawn.done();
		drawn = draw(BarTile, { answer: monthly, drill: { ...recordingDrill(), isOpen: () => false } });
		expect(strengths()).toEqual([null, null, null]);
	});

	it("keeps a dot on the point of a line the drill started from, and none elsewhere", () => {
		drawn = draw(LineTile, { answer: monthly, drill: fromOctober() });
		const dots = [...drawn.host.querySelectorAll("circle.dd-chart-held")];
		expect(dots).toHaveLength(1);
		drawn.done();
		drawn = draw(LineTile, { answer: monthly, drill: recordingDrill() });
		expect(drawn.host.querySelectorAll("circle.dd-chart-held")).toHaveLength(0);
	});
});
