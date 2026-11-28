import type { DrillState, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { tileDrill } from "../src/drill/props";
import { ENGLISH, ListTile } from "../src/index";

// A list row opens what is behind it. A drill is of a value, so the line a row opens is a
// value whatever the row ends in: a list of what just happened ends in when, which is a group.

afterEach(cleanup);

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Subject", type: "string" },
	{ id: "d2", role: "dimension", label: "Opened", type: "time" },
	{ id: "m1", role: "measure", label: "Tickets", type: "int" },
	{ id: "m2", role: "measure", label: "Replies", type: "int" },
];

const answer = {
	widgetId: "waiting",
	columns,
	rows: [["Cannot reset my password", "2026-11-28T16:08:00.000000Z", 1, 4]],
	status: "complete",
	receipt: {},
	drill: { answer: "now", execution: "exec" },
} as const;

/** The list, its rows ending in `meta`, and the states its rows open. */
function listOf(meta: string | undefined, shown: readonly ResultColumn[] = columns) {
	const opened: DrillState[] = [];
	const cut = {
		...answer,
		columns: shown,
		rows: answer.rows.map((row) => row.slice(0, shown.length)),
	};
	const drill = tileDrill({
		answer: cut,
		format: { messages: ENGLISH },
		origin: { kind: "dashboard", dashboardId: "support", widgetId: "waiting", picks: {} },
		onDrill: (state) => {
			opened.push(state);
		},
	});
	render(
		<ListTile
			messages={ENGLISH}
			locale="en-US"
			timeZone="UTC"
			widget={{ kind: "list", title: "Urgent", queries: {}, display: { title: "d1", meta } }}
			answer={cut as never}
			{...(drill === undefined ? {} : { drill })}
		/>,
	);
	return opened;
}

const entries = (opened: readonly DrillState[]) => opened.map((state) => state.entry);

describe("a list row's drill", () => {
	it("is of a value when the row ends in a time: the time is a group, which the server refuses as a line", () => {
		const opened = listOf("d2", columns.slice(0, 3));
		fireEvent.click(screen.getByRole("button"));
		expect(entries(opened)).toEqual(["m1"]);
	});

	it("is of the value the row ends in, where it ends in one", () => {
		const opened = listOf("m1");
		fireEvent.click(screen.getByRole("button"));
		expect(entries(opened)).toEqual(["m1"]);
	});

	it("is of the answer's last value where the row ends in a group and there are several, as a row with no end named ends in it", () => {
		const opened = listOf("d2");
		fireEvent.click(screen.getByRole("button"));
		expect(entries(opened)).toEqual(["m2"]);
	});
});

describe("a tile's drill", () => {
	const drill = tileDrill({
		answer,
		format: { messages: ENGLISH },
		origin: { kind: "dashboard", dashboardId: "support", widgetId: "waiting", picks: {} },
		onDrill: () => {
			// Nothing is opened here.
		},
	});

	it("makes a mark for a line of the answer", () => {
		expect(drill?.props(0, "m1")).toMatchObject({ role: "button" });
		expect(drill?.props(0, "m2")).toMatchObject({ role: "button" });
	});

	it("makes no mark for an entry that is no line: a group's id, or one the answer does not have", () => {
		expect(drill?.props(0, "d2")).toBeUndefined();
		expect(drill?.props(0, "m9")).toBeUndefined();
	});
});
