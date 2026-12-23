import { type Scene, tableMeasure } from "@derive-to/dashboards-charts";
import type { ResultColumn } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { answer, type Plan, planOf, tileProps } from "./answer-parts";

// A heatmap tile of two fields that are numbers: acceptance by an offer's length and its
// discount. From a pass over a customer's dashboards, where discounts of 10 to 20 percent were
// offered only at twelve months: the answer, ordered by both fields, first met them in its
// last rows, and the columns read 25, 30, 10.

const LENGTH: ResultColumn = { id: "d1", role: "dimension", label: "Length, months", type: "int" };
const DISCOUNT: ResultColumn = { id: "d2", role: "dimension", label: "Discount, %", type: "int" };
const PLAN: ResultColumn = { id: "d2", role: "dimension", label: "Plan", type: "string" };
const RATE: ResultColumn = { id: "m1", role: "measure", label: "Accepted", type: "int" };

/** Lengths 1 and 12 by discount, in the order a query sorted by both gives them. */
const ROWS = [
	[1, 25, 4],
	[1, 30, 9],
	[12, 10, 2],
	[12, 25, 30],
	[12, 30, 7],
];
const room = { width: 640, height: 320, measure: tableMeasure, locale: "en-US" };

/** How a heatmap tile over an answer is drawn. */
const planned = (columns: ResultColumn[], rows: (string | number)[][]) =>
	planOf(tileProps(answer(columns, rows), "heatmap"), "heatmap") ?? neverPlan();
/** The rows of the answer a scene has marks of. */
const markedOf = (plan: Plan, scene: Scene) =>
	new Set((scene.hover?.stops ?? []).flatMap((stop) => plan.pointOf(stop) ?? []));
/** The scene of a heatmap tile over an answer, with or without one of its values held. */
function drawn(columns: ResultColumn[], rows: (string | number)[][], held = false): Scene {
	return planned(columns, rows).draw(room, { held });
}
function neverPlan(): never {
	throw new Error("No plan for a heatmap.");
}

/** The words a scene writes, in the order it draws them. */
const wordsOf = (scene: Scene) =>
	scene.nodes.flatMap((node) => (node.kind === "text" ? [node.text] : []));
/** The words a scene writes from a list, top to bottom. */
const downOf = (scene: Scene, among: readonly string[]) =>
	scene.nodes
		.flatMap((node) => (node.kind === "text" && among.includes(node.text) ? [node] : []))
		.toSorted((a, b) => a.y - b.y)
		.map((node) => node.text);
/** The words over the two fields, which are written among the columns' names. */
const TITLES = new Set([LENGTH.label, DISCOUNT.label, PLAN.label]);
/** The names over a grid's columns, left to right. */
const columnsOf = (scene: Scene) =>
	scene.nodes
		.flatMap((node) => (node.kind === "text" && node.part === "column" ? [node] : []))
		.filter((node) => !TITLES.has(node.text))
		.toSorted((a, b) => a.x - b.x)
		.map((node) => node.text);
const outlines = (scene: Scene) =>
	scene.nodes.filter((node) => node.kind === "path" && node.part === "best").length;

describe("a heatmap tile's columns", () => {
	it("are in their numbers' order, whatever order the answer first met them in", () => {
		const scene = drawn([LENGTH, DISCOUNT, RATE], ROWS);
		expect(columnsOf(scene)).toEqual(["10", "25", "30"]);
	});

	it("keep the answer's order where the field is names, which have no order of their own", () => {
		const rows = [
			[1, "Plus", 4],
			[1, "Core", 9],
			[12, "Annual", 2],
		];
		const scene = drawn([LENGTH, PLAN, RATE], rows);
		expect(columnsOf(scene)).toEqual(["Plus", "Core", "Annual"]);
	});

	it("follow the order a field declares for its values, across and down", () => {
		const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
		const DAY: ResultColumn = { ...PLAN, label: "Weekday", values: DAYS };
		const HOUR_DAY: ResultColumn = {
			...LENGTH,
			id: "d1",
			label: "Day",
			type: "string",
			values: DAYS,
		};
		const across = drawn(
			[LENGTH, DAY, RATE],
			[
				[1, "Sat", 4],
				[1, "Fri", 9],
				[1, "Mon", 2],
				[1, "Sun", 3],
			],
		);
		expect(columnsOf(across).filter((t) => t !== "Weekday")).toEqual(["Mon", "Fri", "Sat", "Sun"]);
		const down = drawn(
			[HOUR_DAY, PLAN, RATE],
			[
				["Sun", "Core", 1],
				["Mon", "Core", 2],
				["Wed", "Core", 3],
			],
		);
		expect(downOf(down, DAYS)).toEqual(["Mon", "Wed", "Sun"]);
	});
});

describe("a heatmap tile with one of its cells held", () => {
	it("leaves out the outline of its best cell: the cell a reader opened is the one marked", () => {
		expect(outlines(drawn([LENGTH, DISCOUNT, RATE], ROWS))).toBe(1);
		expect(outlines(drawn([LENGTH, DISCOUNT, RATE], ROWS, true))).toBe(0);
		expect(wordsOf(drawn([LENGTH, DISCOUNT, RATE], ROWS, true))).not.toContain("Highest");
	});
});

describe("a heatmap of fields that keep a place for every value", () => {
	const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
	const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
	const HOUR = {
		...LENGTH,
		label: "Hour",
		type: "string",
		values: HOURS,
		everyValue: true,
	} satisfies ResultColumn;
	const DAY = { ...PLAN, label: "Day", values: DAYS, everyValue: true } satisfies ResultColumn;

	it("has a place for every hour and day, and a mark only where the answer has a row", () => {
		const plan = planned(
			[HOUR, DAY, RATE],
			[
				["09:00", "Tue", 4],
				["17:00", "Fri", 9],
			],
		);
		const scene = plan.draw({ ...room, height: 720 }, { held: false });
		expect(plan.points).toBe(24 * 7);
		expect(columnsOf(scene).filter((name) => DAYS.includes(name))).toEqual(DAYS);
		expect(downOf(scene, HOURS)).toEqual(HOURS);
		expect(markedOf(plan, scene)).toEqual(new Set([0, 1]));
	});

	it("draws the hours that have a value where there is no room for every hour", () => {
		const plan = planned(
			[HOUR, DAY, RATE],
			[
				["09:00", "Tue", 4],
				["17:00", "Fri", 9],
			],
		);
		const scene = plan.draw({ ...room, height: 240 }, { held: false });
		const hours = downOf(scene, HOURS);
		expect(hours.length).toBeLessThan(24);
		expect(hours).toEqual(expect.arrayContaining(["09:00", "17:00"]));
	});

	it("keeps only the values the answer has where the field does not say so, however many it declares", () => {
		const { everyValue: _hours, ...site } = HOUR;
		const { everyValue: _days, ...tier } = DAY;
		const plan = planned(
			[site, tier, RATE],
			[
				["09:00", "Tue", 4],
				["17:00", "Fri", 9],
			],
		);
		expect(plan.points).toBe(4);
	});
});
