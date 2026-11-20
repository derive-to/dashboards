import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { bucketName, isRunning } from "../src/bucket-name";
import { tileDrill } from "../src/drill/props";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";

afterEach(cleanup);

// A period still running says so after its name on every surface the React kit writes one:
// a mark's name for a screen reader (the drill's `markLabel`, which every chart kit's marks and
// every table's cells take) and a table's own cell. One rule names it (`bucketName`).

const answer: TileAnswer = {
	widgetId: "w",
	columns: [
		{ id: "d1", role: "time", label: "Week", type: "time", member: "task.created", grain: "week" },
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [
		["2026-11-09", 12],
		["2026-11-16", 0],
	],
	time: {
		grain: "week",
		buckets: [
			{ label: "2026-11-09", from: "2026-11-09T00:00:00Z", to: "2026-11-16T00:00:00Z" },
			{
				label: "2026-11-16",
				from: "2026-11-16T00:00:00Z",
				to: "2026-11-23T00:00:00Z",
				partial: "end",
			},
		],
	},
	status: "complete",
	// SAFETY: the receipt is not read by a mark's name or a table's cells.
	receipt: {} as TileAnswer["receipt"],
	drill: { execution: "e", answer: "a" },
};

describe("a bucket's name", () => {
	it("says so far exactly when its data stops before its end", () => {
		const buckets: Parameters<typeof bucketName>[1][] = [
			{},
			{ partial: "start" },
			{ partial: "end" },
			{ partial: "both" },
		];
		expect(buckets.map((b) => bucketName("Nov 16", b, ENGLISH))).toEqual([
			"Nov 16",
			"Nov 16",
			"Nov 16 (so far)",
			"Nov 16 (so far)",
		]);
		expect(isRunning({})).toBe(false);
	});

	it("says so far in a mark's name, for the running week only", () => {
		const drill = tileDrill({
			answer,
			format: { messages: ENGLISH, locale: "en-US" },
			origin: { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} },
			onDrill: () => {
				// Not opened here.
			},
		});
		const names = [0, 1].map((row) => drill?.props(row)?.["aria-label"]);
		expect(names[0]).not.toContain("so far");
		expect(names[1]).toContain("(so far), 0");
	});

	it("says so far in a table's cell, for the running week only", () => {
		const { container } = render(
			<TableTile
				answer={answer}
				widget={{ kind: "table", title: "Tasks", queries: {} }}
				messages={ENGLISH}
				locale="en-US"
			/>,
		);
		const weeks = [...container.querySelectorAll("tbody td:first-child")].map(
			(cell) => cell.textContent,
		);
		expect(weeks).toEqual(["Nov 9", "Nov 16 (so far)"]);
	});
});
