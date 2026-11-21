import type { ResultColumn } from "@derive-to/dashboards-core";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENGLISH, ListTile } from "../src/index";

// A list that ends in times reads the clock each minute. Every row was drawn again at each
// tick, though most say the same as before: a row from last month is written as its date, and
// one from three hours ago still reads "3 hr. ago" a minute on.

const drawn = vi.hoisted(() => ({ titles: [] as string[] }));

vi.mock("../src/RowBody", async (original) => {
	const real = await original<typeof import("../src/RowBody")>();
	return {
		...real,
		RowBody: (props: Parameters<typeof real.RowBody>[0]) => {
			drawn.titles.push(props.row.title);
			return real.RowBody(props);
		},
	};
});

const MINUTE = 60_000;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2026-11-20T21:43:00Z"));
	drawn.titles.length = 0;
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Who", type: "string" },
	{ id: "d2", role: "dimension", label: "Saved at", type: "time" },
];

const tile = (
	<ListTile
		messages={ENGLISH}
		locale="en-US"
		timeZone="UTC"
		widget={{
			kind: "list",
			title: "Recent saves",
			queries: {},
			display: { title: "d1", meta: "d2" },
		}}
		answer={
			{
				columns,
				rows: [
					["minutes", "2026-11-20T21:02:00.000000Z"],
					["hours", "2026-11-20T18:40:00.000000Z"],
					["weeks", "2026-11-03T08:00:00.000000Z"],
				],
			} as never
		}
	/>
);

describe("a list that reads the clock", () => {
	it("draws again at a tick only the rows whose words the minute changed", () => {
		render(tile);
		drawn.titles.length = 0;
		act(() => {
			vi.advanceTimersByTime(MINUTE);
		});
		// "41 min. ago" is "42 min. ago" now; "3 hr. ago" and the date from weeks back are as they were.
		expect(drawn.titles).toEqual(["minutes"]);
	});
});
