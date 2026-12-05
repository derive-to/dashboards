import { describe, expect, it } from "vitest";
import { lineChart } from "../src/index";
import { env, first, of, table, texts } from "./helpers";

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

describe("a level's words in a narrow chart", () => {
	const flat = table([[600, 610, 590, 605, 600, 615]]);
	const goal = [{ value: 606, label: "The 95th percentile of all requests" }];

	it("cut the name and keep the value whole", () => {
		const scene = lineChart(flat, { references: goal }, { ...env, width: 200 });
		expect(first(texts(scene, "reference"))).toMatch(/^The 95th.*… \$606$/u);
	});

	it("are the value alone when the name has no room, and nothing when the value has none", () => {
		const narrow = lineChart(flat, { references: goal }, { ...env, width: 90 });
		const none = lineChart(flat, { references: goal }, { ...env, width: 50 });
		expect(texts(narrow, "reference")).toEqual(["$606"]);
		expect(texts(none, "reference")).toEqual([]);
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

describe("a span note", () => {
	it("from the chart's first bucket is shaded and named: it starts at the plot's edge", () => {
		const months = table([[10, 20, 30, 40, 50, 60]]);
		const start = first(months.x.buckets).from;
		const end = first(months.x.buckets.slice(2)).to;
		const scene = lineChart(months, { events: [{ at: start, to: end, label: "Launch" }] }, env);
		expect(of(scene, "event", "rect")).toHaveLength(1);
		expect(texts(scene, "event")).toEqual(["Launch"]);
	});
});
