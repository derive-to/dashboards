import { ENGLISH } from "@derive-to/dashboards-react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { BarTile, LineTile } from "../src/index";
import { summedNote } from "../src/words";
import { tileProps } from "./answer-parts";
import {
	byStatusAndPriority,
	doneByStatusAndPriority,
	fiveByStatus,
	tasksAndHoursByStatus,
	weekly,
	weeklyTwoUnits,
} from "./answers";
import { stubResizeObserver } from "./stubs";

// The note under a tile's chart: what the chart does not draw, named where the dashboards'
// other tiles name it, the first few by name and the rest counted.

beforeAll(() => {
	stubResizeObserver(480, 240);
});
afterEach(cleanup);

const texts = (selector: string) =>
	[...screen.getByRole("table").querySelectorAll(selector)].map((cell) => cell.textContent);
const columnNames = () => texts("thead th");
const cells = () => texts("tbody td");
const note = (container: HTMLElement) => container.querySelector(".dd-chart-note")?.textContent;

describe("what a tile does not draw", () => {
	it.each([
		["line", LineTile],
		["bar", BarTile],
	] as const)("is a second unit over time on a %s tile, named under the chart", (kind, Kind) => {
		const { container } = render(<Kind {...tileProps(weeklyTwoUnits, kind)} />);
		expect(columnNames()).toEqual(["Tasks"]);
		expect(note(container)).toBe(ENGLISH.notDrawn(["Revenue"]));
	});

	it("is named inside the chart's box, under the picture, where a host's rule for a chart's note finds it", () => {
		const { container } = render(<BarTile {...tileProps(tasksAndHoursByStatus, "bar")} />);
		expect(container.querySelector(".dd-chart > .dd-c-stage + .dd-chart-note")?.textContent).toBe(
			ENGLISH.notDrawn(["Hours"]),
		);
	});

	it("is nothing when everything is drawn", () => {
		const { container } = render(<LineTile {...tileProps(weekly, "line")} />);
		expect(note(container)).toBeUndefined();
	});

	it("is, for a split that adds up and is drawn whole, what each bar adds up: never 'not drawn'", () => {
		const { container } = render(<BarTile {...tileProps(byStatusAndPriority, "bar")} />);
		expect([columnNames(), cells()]).toEqual([["Tasks"], ["6", "5", ENGLISH.noValue]]);
		expect(note(container)).toBe(summedNote(["high", "low"], ENGLISH));
	});

	it.each([
		[
			"the rest of a split that does not add up",
			doneByStatusAndPriority,
			["Done · high"],
			["100%", "25%"],
			["low"],
		],
		["every measure after the first", tasksAndHoursByStatus, ["Tasks"], ["9", "4"], ["Hours"]],
		[
			"the measures after the first and the ones in another unit, the first few named and all the rest counted last",
			fiveByStatus,
			["Tasks"],
			["4"],
			["Hours", "Bugs", "Reviews", ENGLISH.moreRows(2)],
		],
	] as const)("is %s, named under the chart", (_case, answer, columns, values, left) => {
		const { container } = render(<BarTile {...tileProps(answer, "bar")} />);
		expect([columnNames(), cells()]).toEqual([columns, values]);
		expect(note(container)).toBe(ENGLISH.notDrawn(left));
	});
});
