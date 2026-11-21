import { formatCell, formatInstantAt } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { BarTile, LineTile } from "../src/index";
import { answer, PRIORITY, STATUS, tileProps } from "./answer-parts";
import { doneByStatusAndPriority, losAngelesNight } from "./answers";
import { stubResizeObserver } from "./stubs";

// How a tile names what it draws where the dashboards' own names fall short: a rate split by
// category, whose one drawn part is not the whole measure, and the hour a clock change repeats.

beforeAll(() => {
	stubResizeObserver(480, 240);
});
afterEach(cleanup);

const group = () => screen.getByRole("group");
const texts = (selector: string) =>
	[...screen.getByRole("table").querySelectorAll(selector)].map((cell) =>
		cell.textContent.replaceAll(/\s/gu, " "),
	);
const tip = (container: HTMLElement) => container.querySelector(".dd-c-tip")?.textContent;
/** An hour of the Los Angeles night as the dashboards name it, spaces made plain. */
const hour = (instant: string) =>
	formatInstantAt(instant, "hour", "en-US", "America/Los_Angeles").replaceAll(/\s/gu, " ");

describe("a rate split by category", () => {
	it("names its measure by its column and then the part drawn, in the summary, table and tooltip", () => {
		const { container } = render(<BarTile {...tileProps(doneByStatusAndPriority, "bar")} />);
		fireEvent.keyDown(group(), { key: "ArrowDown" });
		expect(group().getAttribute("aria-label")).toBe(
			"Bar chart of Done · high, 2 rows. Highest: done, 100%.",
		);
		expect(texts("thead th")).toEqual(["Done · high"]);
		expect(tip(container)).toBe("doneDone · high100%");
	});
});

/** An average by status, split by priority: open's parts are 3 and 5, which are not 8 of anything. */
const average = (said: { additive?: boolean }) =>
	answer(
		[
			STATUS,
			PRIORITY,
			{ id: "m9", role: "measure", label: "Cycle days", type: "decimal", ...said },
		],
		[
			["open", "high", 3],
			["open", "low", 5],
			["done", "high", 2],
		],
	);

describe("a split of a measure that does not add up", () => {
	it.each([
		["the answer says it does not", { additive: false }],
		["the answer does not say", {}],
	])("is never summed into one bar when %s: its first part is drawn, and named", (_name, said) => {
		render(<BarTile {...tileProps(average(said), "bar")} />);
		expect(group().getAttribute("aria-label")).toBe(
			"Bar chart of Cycle days · high, 2 rows. Highest: open, 3.",
		);
		expect(texts("tbody td")).toEqual(["3", "2"]);
	});

	it("is summed where the answer says the measure adds up", () => {
		render(<BarTile {...tileProps(average({ additive: true }), "bar")} />);
		expect(texts("tbody td")).toEqual(["8", "2"]);
	});
});

describe("the hour a clock change repeats", () => {
	it("is named twice apart by its zone's short name, every other hour as the dashboards name it", () => {
		render(<LineTile {...tileProps(losAngelesNight, "line")} />);
		expect(texts("tbody th")).toEqual([
			hour("2026-11-01T07:00:00Z"),
			`${hour("2026-11-01T08:00:00Z")} PDT`,
			`${hour("2026-11-01T09:00:00Z")} PST`,
			hour("2026-11-01T10:00:00Z"),
		]);
	});

	it("is named by a tile as a dashboard table names its cell, every hour of the answer", () => {
		render(<LineTile {...tileProps(losAngelesNight, "line")} />);
		const at = { locale: "en-US", timeZone: "America/Los_Angeles" };
		const column = losAngelesNight.columns[0];
		const hours = ["07", "08", "09", "10"].map((h) => `2026-11-01T${h}:00:00.000000Z`);
		const cells = hours.map((label) => formatCell(label, column, at));
		expect(texts("tbody th")).toEqual(cells.map((cell) => cell.replaceAll(/\s/gu, " ")));
	});
});
