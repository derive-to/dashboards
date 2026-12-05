import { describe, expect, it } from "vitest";
import { answer, planOf, STATUS, TASKS, tileEnv, tileProps, time, WEEK } from "./answer-parts";

// A chart of filled marks keeps to the palette: past it a colour is told apart by a hollow,
// dashed mark, which on many stacked series reads as a broken chart. A line keeps every series.

const ENV = tileEnv({ width: 480, height: 280 });

/** Tasks per week by nine statuses, the ninth largest: "s9" holds 9 a week, "s1" holds 1. */
const nine = answer(
	[WEEK, STATUS, TASKS],
	["2026-11-09", "2026-11-16"].flatMap((week) =>
		Array.from({ length: 9 }, (_, i) => [week, `s${String(i + 1)}`, i + 1]),
	),
	{ time },
);

const drawnSeries = (kind: "bar" | "line") => {
	const plan = planOf(tileProps(nine, kind), kind);
	const names = plan?.draw(ENV).hover?.stops[0]?.items.map((item) => item.label) ?? [];
	return { names, notDrawn: plan?.notDrawn };
};

describe("a chart over time past the palette", () => {
	it("draws the largest series as columns and names the rest", () => {
		const { names, notDrawn } = drawnSeries("bar");
		expect(names.toSorted()).toEqual(["s4", "s5", "s6", "s7", "s8", "s9"]);
		expect(notDrawn?.join(" ")).toMatch(/s1.*s2.*s3|s3.*s2.*s1/u);
	});

	it("draws every series as lines", () => {
		expect(drawnSeries("line").names).toHaveLength(9);
	});
});
