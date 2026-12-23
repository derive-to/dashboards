import type { AnswerDrill, DrillState, TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { joined } from "../src/comparison";
import { tileDrill } from "../src/drill/props";
import { ENGLISH } from "../src/index";
import { receipt } from "./fake";

// A widget that draws other queries beside its main one (`display.compareQueries`): their rows
// are joined on their groups, and each mark drills the query it is of.

/** An answer sealed for a drill, every row of it open. */
const sealed = (name: string): AnswerDrill => ({ answer: name, execution: `run-${name}` });

const answer = (name: string, rows: readonly (readonly [string, number])[]): TileAnswer => ({
	widgetId: "w",
	columns: [
		{ id: "d1", role: "dimension", label: "Status", type: "string" },
		{ id: "m1", role: "measure", label: name, type: "int" },
	],
	rows: rows.map(([group, n]) => [group, { t: "int", v: String(n) }]),
	status: "complete",
	receipt,
	drill: sealed(name),
});

const main = answer("Now", [
	["open", 5],
	["done", 3],
]);
const before = answer("Before", [
	["done", 2],
	["lost", 1],
]);
const both = joined({ ...main, comparisonSeries: [{ query: "before", answer: before }] });
if (both === undefined || "error" in both) throw new Error("No answer.");

describe("a tile that draws other queries beside its own", () => {
	it("joins their rows on their groups, and leaves a group one of them lacks with no value", () => {
		expect(both).toMatchObject({
			columns: [{ id: "d1" }, { id: "m1" }, { id: "before_m1", label: "Before" }],
			rows: [
				["open", { v: "5" }, null],
				["done", { v: "3" }, { v: "2" }],
				["lost", null, { v: "1" }],
			],
		});
	});

	it("is the answer itself where it draws one query", () => {
		expect(joined(main)).toBe(main);
	});

	it("drills the query a mark is of, by its row there, and nothing where that query has no row", () => {
		const opened: DrillState[] = [];
		const drill = tileDrill({
			answer: both,
			origin: { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} },
			format: { messages: ENGLISH },
			onDrill: (state) => {
				opened.push(state);
			},
		});
		drill?.open(1, "before_m1");
		drill?.open(1, "m1");
		drill?.open(0, "before_m1");
		expect(opened).toMatchObject([
			{ origin: { query: "before" }, entry: "m1", execution: "run-Before", path: ["Before#0"] },
			{ entry: "m1", execution: "run-Now", path: ["Now#1"] },
		]);
		expect(opened[1]?.origin).not.toHaveProperty("query");
	});
});
