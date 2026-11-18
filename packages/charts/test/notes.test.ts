import { describe, expect, it } from "vitest";
import { lineChart } from "../src/index";
import { env, first, of, table } from "./helpers";

// What a chart over time is read against, and the names at its lines' ends, one case for each
// rule a law over all data cannot say: where a level's name goes beside a steep line, and how a
// label is tied to a line that stops before the last period.

describe("a level's name", () => {
	it("keeps clear of a steep line: it is set at the end of the level the line does not cross", () => {
		const steep = table([[0, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100]]);
		const scene = lineChart(steep, { references: [{ value: 50, label: "Goal" }] }, env);
		expect(first(of(scene, "reference", "text"))).toMatchObject({
			text: "Goal $50",
			anchor: "end",
		});
	});
});

describe("the name at a line's end", () => {
	it("is tied by a leader to where its line stops, when that is before the last period", () => {
		const early = table([
			[10, 20, 30, 40],
			[12, 32, null, null],
		]);
		const scene = lineChart(early, {}, env);
		expect(of(scene, "end-label", "text").map((label) => label.key)).toEqual(["s0", "s1"]);
		expect(of(scene, "leader", "path")).toHaveLength(1);
	});
});
