import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileDrill } from "@derive-to/dashboards-react";
import { act } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { BarTile, toSeries } from "../src/index";
import { openPoint } from "../src/marks";

// React runs effects and events synchronously inside act() in a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const receipt = {
	queryHash: "0",
	provider: "builtin",
	trust: "builtin" as const,
	sources: ["task"],
	answeredBy: "base",
	cache: "off" as const,
	calendar: { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 },
	dataThrough: "2026-11-11T00:00:00Z",
	computedAt: "2026-11-11T00:00:00Z",
	consistency: "snapshot" as const,
	durationMs: 1,
	rowsReturned: 1,
	filter: { all: [] },
	coverage: { applied: [], dropped: [] },
	warnings: [],
};

/** Tasks by status and priority: a segmented bar, Other on top, a total not drawn. */
const answer: TileAnswer = {
	widgetId: "w",
	columns: [
		{ id: "d1", role: "dimension", label: "Status", type: "string", member: "task.status" },
		{ id: "d2", role: "dimension", label: "Priority", type: "string", member: "task.priority" },
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [
		["open", "high", 2],
		["open", { mark: "other" }, 1],
		["done", "high", 4],
		[{ mark: "all" }, { mark: "all" }, 7],
	],
	status: "complete",
	receipt,
	drill: { execution: "e", answer: "a" },
};

/** A drill that opens what it is asked, and has props for every row. */
function fakeDrill(): TileDrill & { opened: unknown[] } {
	const opened: unknown[] = [];
	return {
		opened,
		open: (row, entry) => {
			opened.push([row, entry]);
		},
		openAll: () => {
			opened.push("all");
		},
		props: (row, entry) => ({
			role: "button",
			tabIndex: -1,
			"aria-label": `row ${JSON.stringify(row)}`,
			"data-drill": "",
			"data-roving": "",
			onClick: () => {
				opened.push([row, entry]);
			},
			onKeyDown: (e) => {
				if (e.key === "Enter") opened.push([row, entry]);
			},
		}),
	};
}

describe("a chart's marks drill", () => {
	it("maps a segment back to its row, Other included, and never to the total", () => {
		const drawn = toSeries(answer);
		const open = drawn.points.findIndex((p) => p.x === "open");
		expect(drawn.rowAt(open, 's"high"')).toBe(0);
		expect(drawn.rowAt(open, "other")).toBe(1);
		expect(drawn.points.map((p) => p.x)).toEqual(["open", "done"]);
	});

	it("opens the row behind a clicked bar segment, with its line", () => {
		const drill = fakeDrill();
		const drawn = toSeries(answer);
		for (const series of drawn.series.filter((s) => s.key === "other"))
			openPoint(drill, drawn, { point: 0, series });
		expect(drill.opened).toEqual([[1, "m1"]]);
	});

	it("opens every mark from the keyboard, each named, the total not among them", () => {
		const drill = fakeDrill();
		const host = document.createElement("div");
		const root = createRoot(host);
		act(() => {
			root.render(
				<BarTile
					answer={answer}
					widget={{ kind: "bar", title: "T", queries: {} }}
					messages={ENGLISH}
					drill={drill}
				/>,
			);
		});
		const marks = [...host.querySelectorAll(".dd-chart-marks button")];
		expect(marks.map((b) => b.textContent)).toEqual(["row 0", "row 1", "row 2"]);
		act(() => {
			marks[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		});
		expect(drill.opened).toEqual([[2, "m1"]]);
		act(() => {
			root.unmount();
		});
	});
});
