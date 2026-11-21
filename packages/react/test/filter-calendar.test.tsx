import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FilterBarOptions } from "../src/index";
import { draw } from "./filter-fixtures";

// The calendar of a date control. A dashboard of what happened has nothing after today, and a
// range that runs into next month reads as a chart that broke: so a day to come cannot be
// picked, by pointer or by key, unless the host says its dashboard holds days to come.

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	// A Friday, at an hour that is the same day in every zone a test runs in.
	vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const day = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const TODAY = "Friday, November 20, 2026";
const TOMORROW = "Saturday, November 21, 2026";

/** The bar with its date control's calendar open: last month and this one. */
async function opened(options: FilterBarOptions = {}) {
	const seen = draw(options);
	fireEvent.click(screen.getByRole("button", { name: "Change Created: Each widget's own" }));
	await screen.findByRole("button", { name: TODAY });
	return seen;
}

describe("a day after today", () => {
	it("cannot be picked, and today can", async () => {
		const seen = await opened();
		expect(day(TOMORROW).disabled).toBe(true);
		expect(day(TODAY).disabled).toBe(false);
		fireEvent.click(day("Wednesday, November 18, 2026"));
		fireEvent.click(day(TOMORROW));
		// The range is still open at one end: the day to come was not taken.
		expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply" }).disabled).toBe(true);
		fireEvent.click(day(TODAY));
		fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		expect(seen.at(-1)).toEqual({ range: { from: "2026-11-18", to: "2026-11-21" } });
	});

	it("is not reached by the arrow keys: they stop at today", async () => {
		await opened();
		fireEvent.keyDown(day(TODAY), { key: "ArrowRight" });
		expect(day(TODAY).tabIndex).toBe(0);
		fireEvent.keyDown(day(TODAY), { key: "ArrowLeft" });
		expect(day("Thursday, November 19, 2026").tabIndex).toBe(0);
		// A week on from the 19th is to come: the keyboard's day is today.
		fireEvent.keyDown(day("Thursday, November 19, 2026"), { key: "ArrowDown" });
		expect(day(TODAY).tabIndex).toBe(0);
	});

	it("has no month to turn to: Next month is off while this month is shown, and on again a month back", async () => {
		await opened();
		const next = screen.getByRole<HTMLButtonElement>("button", { name: "Next month" });
		expect(next.disabled).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
		expect(next.disabled).toBe(false);
		fireEvent.click(next);
		expect(next.disabled).toBe(true);
		// The keyboard's day came along a month and stopped at today, never on a day to come.
		expect(
			screen.queryAllByRole("button", { name: /2026$/u }).filter((b) => b.tabIndex === 0),
		).toEqual([day(TODAY)]);
	});

	it("is never where the keyboard rests, though the range picked runs past today: a shared link, or a default in code", async () => {
		// Picked 25 November to 5 December, opened on the 20th: the one day Tab could reach was the
		// 25th, which cannot be pressed, so the keyboard had no way into the grid.
		draw({}, { range: { from: "2026-11-25", to: "2026-12-05" } });
		fireEvent.click(screen.getByRole("button", { name: /^Change Created/u }));
		await screen.findByRole("button", { name: TODAY });
		// The calendar's days are named by their weekday; the chip that opened it is not.
		const days = screen.queryAllByRole<HTMLButtonElement>("button", {
			name: /day, \w+ \d+, 2026$/u,
		});
		expect(days.filter((b) => b.tabIndex === 0)).toEqual([day(TODAY)]);
		expect(day(TODAY).disabled).toBe(false);
	});

	it("can be picked where the host says the dashboard holds days to come", async () => {
		const seen = await opened({ futureDays: true });
		expect(day(TOMORROW).disabled).toBe(false);
		expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next month" }).disabled).toBe(
			false,
		);
		fireEvent.click(day(TODAY));
		fireEvent.click(day(TOMORROW));
		fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		expect(seen.at(-1)).toEqual({ range: { from: "2026-11-20", to: "2026-11-22" } });
	});
});
