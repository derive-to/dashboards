import {
	AMOUNT,
	answer,
	DONE,
	HOURS,
	MORE_COUNTS,
	PRIORITY,
	REVENUE,
	receipt,
	STATUS,
	TASKS,
	time,
	WEEK,
} from "./answer-parts";

// Answers written by hand, as a server sends them, for the tests of the tiles and of the way
// from an answer to the charts' data. Only answers live here: the tile laws draw every one.

/** Tasks per week, one series. */
export const weekly = answer(
	[WEEK, TASKS],
	[
		["2026-11-09", 12],
		["2026-11-16", 5],
	],
	{ time },
);

/** Tasks per week, newest first: rows out of time order, as a query sorted that way sends them. */
export const weeklyNewestFirst = answer(
	[WEEK, TASKS],
	[
		["2026-11-16", 5],
		["2026-11-09", 12],
	],
	{ time },
);

/** Tasks per week by status, the statuses past the limit folded into Other. */
export const weeklyByStatus = answer(
	[WEEK, STATUS, TASKS],
	[
		["2026-11-09", "open", 7],
		["2026-11-09", { mark: "other" }, 2],
		["2026-11-16", "open", 3],
		["2026-11-16", { mark: "other" }, 1],
	],
	{ time },
);

/** Tasks by status: Other the largest, one status with no value. */
export const byStatus = answer(
	[STATUS, TASKS],
	[
		["open", 4],
		["done", 9],
		["blocked", null],
		[{ mark: "other" }, 20],
		[{ mark: "all" }, 33],
	],
);

/** Two days in Tokyo: each day starts at 15:00 UTC the evening before. */
export const tokyoDaily = answer(
	[{ ...WEEK, label: "Day", grain: "day" }, TASKS],
	[
		["2026-11-09", 3],
		["2026-11-10", 4],
	],
	{
		receipt: { ...receipt, calendar: { ...receipt.calendar, timezone: "Asia/Tokyo" } },
		time: {
			grain: "day" as const,
			buckets: [
				{
					label: "2026-11-09",
					from: "2026-11-08T15:00:00.000000Z",
					to: "2026-11-09T15:00:00.000000Z",
				},
				{
					label: "2026-11-10",
					from: "2026-11-09T15:00:00.000000Z",
					to: "2026-11-10T15:00:00.000000Z",
				},
			],
		},
	},
);

/** Two hours in Tokyo, by the instant each starts, the later first. */
export const tokyoHourly = answer(
	[{ ...WEEK, label: "Hour", grain: "hour" }, TASKS],
	[
		["2026-11-09T16:00:00.000000Z", 2],
		["2026-11-09T15:00:00.000000Z", 6],
	],
	{
		receipt: { ...receipt, calendar: { ...receipt.calendar, timezone: "Asia/Tokyo" } },
		time: {
			grain: "hour" as const,
			buckets: [
				{
					label: "2026-11-09T15:00:00.000000Z",
					from: "2026-11-09T15:00:00.000000Z",
					to: "2026-11-09T16:00:00.000000Z",
				},
				{
					label: "2026-11-09T16:00:00.000000Z",
					from: "2026-11-09T16:00:00.000000Z",
					to: "2026-11-09T17:00:00.000000Z",
				},
			],
		},
	},
);

/** Tasks and revenue per week: two units, so revenue is read on a second axis. */
export const weeklyTwoUnits = answer(
	[WEEK, TASKS, REVENUE],
	[
		["2026-11-09", 12, { t: "decimal", v: "1200.50" }],
		["2026-11-16", 5, { t: "decimal", v: "300" }],
	],
	{ time },
);

/** Tasks and hours per week: two measures in one unit, read on one axis, which do not add up. */
export const weeklyTasksAndHours = answer(
	[WEEK, TASKS, HOURS],
	[
		["2026-11-09", 4, 12],
		["2026-11-16", 6, 3],
	],
	{ time },
);

/** Tasks per week, and a row with no week. */
export const weeklyWithNoWeek = answer(
	[WEEK, TASKS],
	[
		["2026-11-09", 12],
		[null, 4],
		["2026-11-16", 5],
	],
	{ time },
);

/** Tasks by status, split by priority; blocked has no value in any part. */
export const byStatusAndPriority = answer(
	[STATUS, PRIORITY, TASKS],
	[
		["open", "high", 2],
		["open", "low", 4],
		["done", "high", 5],
		["blocked", "high", null],
		["blocked", "low", null],
	],
);

/** The share done by status, split by priority: a rate, which is never summed. */
export const doneByStatusAndPriority = answer(
	[STATUS, PRIORITY, DONE],
	[
		["open", "high", 0.25],
		["open", "low", 0.5],
		["done", "high", 1],
	],
);

/** Tasks and hours by status. */
export const tasksAndHoursByStatus = answer(
	[STATUS, TASKS, HOURS],
	[
		["open", 4, 10],
		["done", 9, 30],
	],
);

/** Five counts and an amount of money by status: more left out than a note names, of both kinds. */
export const fiveByStatus = answer(
	[STATUS, TASKS, HOURS, ...MORE_COUNTS, REVENUE],
	[["open", 4, 10, 2, 3, 1, 100]],
);

/** An amount by status, one too long for a float to hold exactly. */
export const exactByStatus = answer(
	[STATUS, AMOUNT],
	[
		["open", { t: "decimal", v: "12345678901234567.89" }],
		["done", { t: "decimal", v: "5" }],
	],
);

/** An amount by status, split by priority: summed, one sum too long for a float to hold exactly. */
export const exactSplit = answer(
	[STATUS, PRIORITY, AMOUNT],
	[
		["open", "high", { t: "decimal", v: "12345678901234567.89" }],
		["open", "low", { t: "decimal", v: "0.01" }],
		["done", "high", { t: "decimal", v: "5" }],
	],
);

/** An amount per week, one too long for a float to hold exactly. */
export const exactWeekly = answer(
	[WEEK, AMOUNT],
	[
		["2026-11-09", { t: "decimal", v: "12345678901234567.89" }],
		["2026-11-16", { t: "decimal", v: "5" }],
	],
	{ time },
);

/** Tasks by a long list of statuses: more than a short chart has rows for. */
export const manyStatuses = answer(
	[STATUS, TASKS],
	Array.from({ length: 30 }, (_, i) => [`status ${String(i)}`, 30 - i]),
);

/** An hour in Los Angeles, its instant as a bucket's label and its first and next instants. */
const laHour = (from: string, to: string) => ({ label: from, from, to });

/**
 * Four hours of the night clocks went back in Los Angeles: 1 AM came twice, first in daylight
 * time (08:00 UTC), then in standard time (09:00 UTC).
 */
export const losAngelesNight = answer(
	[{ ...WEEK, label: "Hour", grain: "hour" }, TASKS],
	[
		["2026-11-01T07:00:00.000000Z", 1],
		["2026-11-01T08:00:00.000000Z", 2],
		["2026-11-01T09:00:00.000000Z", 3],
		["2026-11-01T10:00:00.000000Z", 4],
	],
	{
		receipt: {
			...receipt,
			calendar: { ...receipt.calendar, timezone: "America/Los_Angeles" },
		},
		time: {
			grain: "hour" as const,
			buckets: [
				laHour("2026-11-01T07:00:00.000000Z", "2026-11-01T08:00:00.000000Z"),
				laHour("2026-11-01T08:00:00.000000Z", "2026-11-01T09:00:00.000000Z"),
				laHour("2026-11-01T09:00:00.000000Z", "2026-11-01T10:00:00.000000Z"),
				laHour("2026-11-01T10:00:00.000000Z", "2026-11-01T11:00:00.000000Z"),
			],
		},
	},
);
