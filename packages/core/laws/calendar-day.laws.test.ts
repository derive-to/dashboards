import { describe, expect, it } from "vitest";
import { readsAs } from "../src/engine/native";
import { Temporal } from "../src/time/temporal";
import { isRealDay } from "../src/time/text-time";

// Law: which days are real (month lengths, leap years) has one owner, `isRealDay`, which text
// time and the engine's native-type test both read. It is the calendar library's own rule on
// every month of every year from 1 to 9999: the last day of each month is real, the day after
// it is not, nor day 0, nor a month 0 or 13.

const YEARS = Array.from({ length: 9999 }, (_, i) => i + 1);
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

describe("a real day", () => {
	it("is a day of a month as the calendar library counts them, years 1 to 9999", () => {
		const wrong = YEARS.flatMap((year) =>
			MONTHS.flatMap((month) => {
				const last = Temporal.PlainYearMonth.from({ year, month }).daysInMonth;
				const holds =
					isRealDay(year, month, 1) &&
					isRealDay(year, month, last) &&
					!isRealDay(year, month, last + 1) &&
					!isRealDay(year, month, 0);
				return holds ? [] : [`${year}-${month}`];
			}),
		);
		expect(wrong).toEqual([]);
	});

	it("is in no month 0 or 13, and is a whole day", () => {
		const bad: [number, number, number][] = [
			[2026, 0, 1],
			[2026, 13, 1],
			[2026, 1, 1.5],
			[2026, 1, Number.NaN],
		];
		expect(bad.filter(([y, m, d]) => isRealDay(y, m, d))).toEqual([]);
	});

	it("is the day the engine's native date test reads, every day of a leap and a common year", () => {
		const wrong = [1900, 2000, 2024, 2026].flatMap((year) =>
			MONTHS.flatMap((month) =>
				Array.from({ length: 32 }, (_, d) => d).flatMap((day) => {
					const text = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
					return readsAs("date", text) === isRealDay(year, month, day) ? [] : [text];
				}),
			),
		);
		expect(wrong).toEqual([]);
	});
});
