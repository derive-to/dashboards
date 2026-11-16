import type { Result } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * An answer over time names its buckets as instants, by the engine's own calendar, and marks
 * the one still running. Charts draw time and "so far" from this, so it is checked through the
 * handler, on the database, in a zone whose clocks change inside the range.
 */
const dash = deriveDashboards({
	...fixtureOptions().options,
	now: () => new Date("2026-11-03T12:00:30Z"),
	time: { timezone: "America/New_York", weekStart: 1 },
});

const over = (grain: string, more: object = {}) => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	time: {
		dimension: "task.createdAt",
		grain,
		range: { last: 3, unit: "day", includeCurrent: true },
		...more,
	},
	fill: "zero",
});

async function answerOf(query: object): Promise<Result> {
	const { status, body } = await call("/query/run", "admin", { query }, { handler: dash.handler });
	expect(status).toBe(200);
	// SAFETY: a 200 from /query/run is a Result; `answers.test.ts` checks it against the schema.
	return body as unknown as Result;
}

describe("an answer over time", () => {
	it("names each day as instants: 25 hours on the day the clocks go back, the day running marked", async () => {
		const answer = await answerOf(over("day"));
		expect(answer.rows.map((row) => row[0])).toEqual(["2026-11-01", "2026-11-02", "2026-11-03"]);
		expect(answer.time).toEqual({
			grain: "day",
			buckets: [
				{
					label: "2026-11-01",
					from: "2026-11-01T04:00:00.000000Z",
					to: "2026-11-02T05:00:00.000000Z",
				},
				{
					label: "2026-11-02",
					from: "2026-11-02T05:00:00.000000Z",
					to: "2026-11-03T05:00:00.000000Z",
				},
				{
					label: "2026-11-03",
					from: "2026-11-03T05:00:00.000000Z",
					to: "2026-11-04T05:00:00.000000Z",
					partial: "end",
				},
			],
		});
	});

	it("marks a week the range starts inside and ends inside at both ends", async () => {
		const { time } = await answerOf(over("week"));
		expect(time?.buckets).toEqual([
			{
				label: "2026-10-26",
				from: "2026-10-26T04:00:00.000000Z",
				to: "2026-11-02T05:00:00.000000Z",
				partial: "start",
			},
			{
				label: "2026-11-02",
				from: "2026-11-02T05:00:00.000000Z",
				to: "2026-11-09T05:00:00.000000Z",
				partial: "end",
			},
		]);
	});

	it("names the comparison period's buckets too, the same stretch before", async () => {
		const answer = await answerOf(over("day", { compare: "previous_period" }));
		expect(answer.compare?.time?.buckets.map((b) => [b.label, b.partial])).toEqual([
			["2026-10-29", undefined],
			["2026-10-30", undefined],
			["2026-10-31", "end"],
		]);
	});

	it.each(["hour", "day", "week", "month", "quarter", "year"])(
		"names every %s its rows hold, and no other",
		async (grain) => {
			const answer = await answerOf(over(grain));
			const cells = [...new Set(answer.rows.map((row) => row[0]))];
			expect(answer.time?.grain).toBe(grain);
			expect(answer.time?.buckets.map((b) => b.label)).toEqual(cells);
		},
	);

	it("has no time axis without a grain", async () => {
		const query = { ...over("day"), time: { ...over("day").time, grain: undefined } };
		expect((await answerOf(JSON.parse(JSON.stringify(query)) as object)).time).toBeUndefined();
	});
});
