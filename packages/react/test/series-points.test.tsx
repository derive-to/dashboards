import type { ResultCell, TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import {
	exactDigits,
	formatInstant,
	formatInstantAt,
	pointCell,
	pointText,
	rowAt,
	toSeries,
} from "../src/index";

// From a chart's point back to the answer, one case for each thing a kit of its own reads: the
// row behind a point, its own cell, that cell as its column writes it, its raw x, whether it is
// Other, and which cells keep every digit.

const answer: Pick<TileAnswer, "columns" | "rows"> = {
	columns: [
		{ id: "d1", role: "dimension" as const, label: "Plan", type: "string" },
		{ id: "m1", role: "measure" as const, label: "Revenue", type: "decimal", unit: "USD" },
	],
	rows: [
		["pro", { t: "decimal", v: "9007199254740993.25" }],
		[{ mark: "other" }, { t: "decimal", v: "12.50" }],
	],
};
const drawn = toSeries(answer, { locale: "en-US" });
const [revenue] = drawn.series;
if (revenue === undefined) throw new Error("the answer draws one series");
const at = (point: number) => ({ point, series: revenue });

describe("a point of a series", () => {
	it("is found in the answer: its row, its own cell, and that cell as its column writes it, every digit kept", () => {
		expect(rowAt(drawn, 0, "m1")).toBe(0);
		expect(pointCell(answer, drawn, at(0))).toEqual({
			t: "decimal",
			v: "9007199254740993.25",
		});
		expect(pointText(answer, drawn, at(0), { locale: "en-US" })).toBe("$9,007,199,254,740,993.25");
	});

	it("has no cell and no text where no row stands behind it", () => {
		expect(pointCell(answer, drawn, at(7))).toBeUndefined();
		expect(pointText(answer, drawn, at(7))).toBeUndefined();
	});

	it("says its raw x as the answer has it, and whether it is Other", () => {
		expect([drawn.xAt(0), drawn.xAt(1), drawn.xAt(7)]).toEqual(["pro", { mark: "other" }, null]);
		expect([drawn.isOther(0), drawn.isOther(1), drawn.isOther(7)]).toEqual([false, true, false]);
	});
});

describe("a cell's exact digits", () => {
	it.each([
		["an exact cell written as a plain decimal", { t: "decimal", v: "12.50" }, "12.50"],
		["a whole number a float holds exactly", 42, "42"],
		["no float that is not whole", 0.1, undefined],
		["no whole number past what a float holds", 2 ** 53, undefined],
		["no exact cell in another form", { t: "decimal", v: "1e3" }, undefined],
		["no text", "12.50", undefined],
		["nothing", null, undefined],
	] satisfies [string, ResultCell, string | undefined][])(
		"are those of %s",
		(_name, cell, digits) => {
			expect(exactDigits(cell)).toBe(digits);
		},
	);
});

describe("a bucket's start, named at its grain in a zone", () => {
	it.each([
		["a day by its date", "day", "Nov 9"],
		["a month by its month and year", "month", "Nov 2026"],
		["an hour by its date and clock time", "hour", "Nov 9, 2026, 5:00 AM"],
	] as const)("names %s", (_name, grain, written) => {
		const start = "2026-11-09T05:00:00.000000Z";
		expect(formatInstantAt(start, grain, "en-US", "UTC").replaceAll(" ", " ")).toBe(written);
	});

	it("is named in the zone given: the same instant is the day before, west of Greenwich", () => {
		const start = "2026-11-09T05:00:00.000000Z";
		expect(formatInstantAt(start, "day", "en-US", "America/Los_Angeles")).toBe("Nov 8");
	});

	it("gives back a text it cannot read as a time, as it is", () => {
		expect(formatInstantAt("not a time", "day", "en-US", "UTC")).toBe("not a time");
	});

	it("reads a time as core's parseTextTime does: what core refuses is given back as sent", () => {
		for (const text of [
			"2026-02-30T00:00:00Z",
			"2026-02-30",
			"2026-11-09T24:00:00Z",
			"Nov 9 2026",
		]) {
			expect(formatInstant(text, "en-US", "UTC")).toBe(text);
			expect(formatInstantAt(text, "day", "en-US", "UTC")).toBe(text);
		}
		expect(formatInstantAt("2026-02-28T00:00:00.0000019Z", "day", "en-US", "UTC")).toBe("Feb 28");
	});
});
