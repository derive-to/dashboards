import { readFileSync } from "node:fs";
import { join } from "node:path";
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

/** The theme's tokens in one of its looks, from the stylesheet every host loads. */
function tokens(look: "light" | "dark"): Map<string, string> {
	const css = readFileSync(join(process.cwd(), "../react/theme.css"), "utf8");
	// Light is every top-level `:root` block; dark is the block a dark page takes.
	const blocks = (opening: string) =>
		css
			.split(opening)
			.slice(1)
			.map((block) => block.slice(0, block.indexOf("\n\t}")));
	const text =
		look === "light"
			? blocks("\n\t:root {").join("\n")
			: (blocks('\n\t:root[data-theme="dark"],')[0] ?? "");
	const pairs = [...text.matchAll(/(--dd-[a-z0-9-]+): (#[0-9a-f]{6});/gu)];
	return new Map(pairs.map((m) => [m[1] ?? "", m[2] ?? ""]));
}

/** Each series colour's contrast on the surface, in both looks. */
const lows = () =>
	(["light", "dark"] as const).flatMap((look) => {
		const theme = tokens(look);
		const surface = theme.get("--dd-surface") ?? "";
		return [1, 2, 3, 4, 5, 6].map((slot) =>
			contrast(theme.get(`--dd-series-${String(slot)}`) ?? "", surface),
		);
	});

/** WCAG relative luminance and contrast. */
const channel = (c: number) => (c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((i) => channel(Number.parseInt(hex.slice(i, i + 2), 16) / 255));
	return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
};
const contrast = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
	return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
};

describe("a running period's bar", () => {
	it("is outlined, dashed, in its series' own colour, which stands at 3:1 on the surface in both looks", () => {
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
		expect(Math.min(...lows())).toBeGreaterThanOrEqual(3);
	});
});
