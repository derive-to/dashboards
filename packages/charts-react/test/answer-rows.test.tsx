import { partsChart, tableMeasure } from "@derive-to/dashboards-charts";
import { ENGLISH } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { answerRows } from "../src/index";
import { byStatus, byStatusAndPriority, doneByStatusAndPriority } from "./answers";

// What a host's own renderer reads of a tile's answer to draw a kind no tile draws: a row a
// category with the answer's text and Other, the measure its column says (whether it adds up),
// and the way back from a stop to the row a drill opens.

const env = { width: 480, height: 160, measure: tableMeasure };
const format = { locale: "en-US", messages: ENGLISH };

/** The rows, the measure and the drill rows of an answer, as a parts chart draws them. */
function read(answer: typeof byStatus) {
	const parts = answerRows({ answer, ...format });
	const scene =
		parts === undefined ? undefined : partsChart(parts.rows, { measure: parts.measure }, env);
	const stops = scene?.hover?.stops ?? [];
	return {
		rows: parts?.rows.map((row) => [row.label, row.value, row.other ?? false]),
		measure: parts === undefined ? undefined : [parts.measure.label, parts.measure.additive],
		opens: stops.map((stop) => [stop.title, parts?.rowAt(stop)]),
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
