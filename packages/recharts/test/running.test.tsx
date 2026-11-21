import { afterEach, describe, expect, it } from "vitest";
import { BarTile, LineTile } from "../src/index";
import { draw, monthly, recordingDrill } from "./draw";

// A period still running is told apart from the rest in every way a reader reads the chart:
// by its name ("so far") wherever it is written, and in the picture by a mark that stands
// at 3:1 on the surface (WCAG 1.4.11), never by a faint fill alone.

let drawn: ReturnType<typeof draw> | undefined;
afterEach(() => {
	drawn?.done();
	drawn = undefined;
});

const SO_FAR = "Nov 2026 (so far)";

describe("a running period's name", () => {
	it.each([
		["bar", BarTile],
		["line", LineTile],
	] as const)("says so far in the %s chart's data table", (_kind, Tile) => {
		drawn = draw(Tile, { answer: monthly });
		const rows = [...drawn.host.querySelectorAll("tbody th")].map((th) => th.textContent);
		expect(rows).toEqual(["Sep 2026", "Oct 2026", SO_FAR]);
	});
});

describe("a running period's bar", () => {
	// That its series' colour stands at 3:1 on the surface in both looks is the theme's
	// (react/test/defaults.test.tsx, "keeps all six series visible").
	it("is outlined, dashed, in its series' own colour", () => {
		drawn = draw(BarTile, { answer: monthly, drill: recordingDrill() });
		const bars = [...drawn.host.querySelectorAll(".recharts-bar-rectangle path")];
		expect(bars).toHaveLength(3);
		const running = bars.at(-1);
		const fill = running?.getAttribute("fill");
		expect(running?.getAttribute("stroke")).toBe(fill);
		expect(running?.getAttribute("stroke-dasharray")).toMatch(/^\d+ \d+$/u);
		expect(Number(running?.getAttribute("stroke-width"))).toBeGreaterThanOrEqual(1.5);
		// The whole periods carry no dash: the dash is what says "running".
		expect(bars[0]?.getAttribute("stroke-dasharray")).toBeNull();
	});
});
