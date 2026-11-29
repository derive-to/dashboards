import { PALETTE, partsChart, tableMeasure, treemapChart } from "@derive-to/dashboards-charts";
import { ENGLISH } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { type AnswerRows, answerRows } from "../src/index";
import { answer as answerOf, STATUS, TASKS } from "./answer-parts";
import {
	byStatus,
	byStatusAndPriority,
	doneByStatusAndPriority,
	tasksAndHoursByStatus,
} from "./answers";

// What a host's own renderer reads of a tile's answer to draw a kind no tile draws: a row a
// category with the answer's text and Other, the measure its column says (whether it adds up),
// and the way back from a stop to the row a drill opens.

const env = { width: 480, height: 160, measure: tableMeasure };
const format = { locale: "en-US", messages: ENGLISH };

/** The rows, the measure and the drill rows of an answer, as a parts chart draws them. */
function read(answer: typeof byStatus) {
	const parts = answerRows({ answer, ...format });
	const scene = partsChart(parts.rows, { measure: parts.measure }, env);
	return {
		rows: parts.rows.map((row) => [row.label, row.value, row.other ?? false]),
		measure: [parts.measure.label, parts.measure.additive],
		opens: (scene.hover?.stops ?? []).map((stop) => [stop.title, parts.rowAt(stop)]),
	};
}

describe("an answer read as rows of one value a category", () => {
	it("takes each category with its value, Other where a limit folded it, and opens each row", () => {
		expect(read(byStatus)).toEqual({
			rows: [
				["open", 4, false],
				["done", 9, false],
				["blocked", null, false],
				["Other", 20, true],
			],
			measure: ["Tasks", true],
			opens: [
				["open", 0],
				["done", 1],
				["Other", 3],
			],
		});
	});

	it("sums a split that adds up, with no one row to open", () => {
		const { rows, measure, opens } = read(byStatusAndPriority);
		expect(rows).toEqual([
			["open", 6, false],
			["done", 5, false],
			["blocked", null, false],
		]);
		expect(measure).toEqual(["Tasks", true]);
		expect(opens.map(([, row]) => row)).toEqual([undefined, undefined]);
	});

	it("draws a split that does not add up by its first part, a measure that never sums", () => {
		const { measure, opens } = read(doneByStatusAndPriority);
		expect(measure).toEqual(["Done · high", false]);
		expect(opens).toEqual([]);
	});
});

/** The answer's row each part of a parts chart of some rows opens. */
const opened = (rows: AnswerRows) =>
	(partsChart(rows.rows, { measure: rows.measure }, env).hover?.stops ?? []).map((stop) =>
		rows.rowAt(stop),
	);

describe("an answer of several values read as rows of one", () => {
	it("draws the first, and names the values it did not draw", () => {
		const { rows, measure, unused } = answerRows({ answer: tasksAndHoursByStatus, ...format });
		expect([rows.map((row) => row.value), measure.label, unused]).toEqual([
			[4, 9],
			"Tasks",
			[{ id: "m2", label: "Hours" }],
		]);
	});

	it("draws the value it is asked for by its column's id, and names the others", () => {
		const hours = answerRows({ answer: tasksAndHoursByStatus, ...format, value: "m2" });
		expect([hours.rows.map((row) => row.value), hours.measure.label, hours.unused]).toEqual([
			[10, 30],
			"Hours",
			[{ id: "m1", label: "Tasks" }],
		]);
		expect(opened(hours)).toEqual([0, 1]);
	});

	it("names none when it draws the one value there is", () => {
		expect(answerRows({ answer: byStatus, ...format }).unused).toEqual([]);
	});

	it("refuses a value no column of the answer is, naming those there are", () => {
		expect(() => answerRows({ answer: tasksAndHoursByStatus, ...format, value: "m9" })).toThrow(
			'value: Expected the id of a value of the answer: m1 (Tasks), m2 (Hours); not "m9".',
		);
	});
});

/** Tasks by `count` statuses, then an Other the answer's limit folded. */
const statuses = (count: number) =>
	answerOf(
		[STATUS, TASKS],
		[
			...Array.from({ length: count }, (_v, i) => [`status ${String(i + 1)}`, count - i]),
			[{ mark: "other" }, 3],
		],
	);

describe("an answer of more categories than the palette has colours", () => {
	it.each([7, 12])(
		"gives %i categories palette places a parts chart and a treemap take",
		(count) => {
			const { rows, measure } = answerRows({ answer: statuses(count), ...format });
			// The categories, then Other, last.
			const places = rows.slice(0, count).map((row) => Number(row.slot));
			expect(places.every((slot) => Number.isInteger(slot))).toBe(true);
			expect(Math.min(...places)).toBeGreaterThanOrEqual(0);
			expect(Math.max(...places)).toBeLessThan(PALETTE);
			// Apart for as long as the palette lasts.
			expect(new Set(places.slice(0, PALETTE)).size).toBe(PALETTE);
			// Other wears no place: it is grey.
			expect(rows.slice(count).map((row) => [row.other, row.slot])).toEqual([[true, undefined]]);
			expect(() => partsChart(rows, { measure }, env)).not.toThrow();
			expect(() => treemapChart(rows, { measure }, env)).not.toThrow();
		},
	);
});
