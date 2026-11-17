import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileDrill, type TileRendererProps } from "@derive-to/dashboards-react";

// Answers written by hand, as a server sends them, for the tests of the tiles and of the way
// from an answer to the charts' data.

const receipt = {
	queryHash: "0",
	provider: "builtin",
	trust: "builtin" as const,
	sources: ["task"],
	answeredBy: "base",
	cache: "off" as const,
	calendar: { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 },
	dataThrough: "2026-11-18T00:00:00Z",
	computedAt: "2026-11-18T00:00:00Z",
	consistency: "snapshot" as const,
	durationMs: 1,
	rowsReturned: 1,
	filter: { all: [] },
	coverage: { applied: [], dropped: [] },
	warnings: [],
};

const WEEK: ResultColumn = {
	id: "t",
	role: "time",
	label: "Week",
	type: "time",
	grain: "week",
	member: "task.createdAt",
};
const STATUS: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Status",
	type: "string",
	member: "task.status",
};
const PRIORITY: ResultColumn = {
	id: "d2",
	role: "dimension",
	label: "Priority",
	type: "string",
	member: "task.priority",
};
const TASKS: ResultColumn = { id: "m1", role: "measure", label: "Tasks", type: "int" };
const HOURS: ResultColumn = { id: "m2", role: "measure", label: "Hours", type: "int" };
const REVENUE: ResultColumn = {
	id: "m3",
	role: "measure",
	label: "Revenue",
	type: "decimal",
	unit: "USD",
};
const DONE: ResultColumn = {
	id: "m4",
	role: "measure",
	label: "Done",
	type: "float",
	format: "percent",
	fraction: true,
};
const AMOUNT: ResultColumn = { id: "m5", role: "measure", label: "Amount", type: "decimal" };

/** Two weeks, the second still running, its instants to the microsecond as a server sends them. */
const time = {
	grain: "week" as const,
	buckets: [
		{ label: "2026-11-09", from: "2026-11-09T00:00:00.000000Z", to: "2026-11-16T00:00:00.000000Z" },
		{
			label: "2026-11-16",
			from: "2026-11-16T00:00:00.000000Z",
			to: "2026-11-23T00:00:00.000000Z",
			partial: "end" as const,
		},
	],
};

const answer = (columns: ResultColumn[], rows: TileAnswer["rows"], more = {}): TileAnswer => ({
	widgetId: "w",
	columns,
	rows,
	status: "complete",
	receipt,
	drill: { execution: "e", answer: "a" },
	...more,
});

/** Tasks per week, one series. */
export const weekly = answer(
	[WEEK, TASKS],
	[
		["2026-11-09", 12],
		["2026-11-16", 5],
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

/** Tasks and revenue per week: two units, so revenue is read on a second axis. */
export const weeklyTwoUnits = answer(
	[WEEK, TASKS, REVENUE],
	[
		["2026-11-09", 12, { t: "decimal", v: "1200.50" }],
		["2026-11-16", 5, { t: "decimal", v: "300" }],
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

/** An amount by status, one too long for a float to hold exactly. */
export const exactByStatus = answer(
	[STATUS, AMOUNT],
	[
		["open", { t: "decimal", v: "12345678901234567.89" }],
		["done", { t: "decimal", v: "5" }],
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

/** A tile's props for an answer. */
export const tileProps = (
	of: TileAnswer,
	kind: "line" | "bar",
	drill?: TileDrill,
	more: Partial<TileRendererProps> = {},
) =>
	({
		answer: of,
		widget: { kind, title: "Tasks", queries: {} },
		messages: ENGLISH,
		locale: "en-US",
		...(drill === undefined ? {} : { drill }),
		...more,
	}) satisfies TileRendererProps;
