import { renderSvg } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { FunnelTile, HeatmapTile, LineTile, MultiplesTile } from "../src/index";
import { type Kind, planOf } from "../src/plan";
import { answer, DONE, HOURS, REVENUE, TASKS, tileEnv, tileProps, WEEK } from "./answer-parts";
import { weeklyByStatus, weeklyWithNoWeek } from "./answers";
import { stubResizeObserver } from "./stubs";

beforeAll(() => {
	stubResizeObserver(480, 280);
});
afterEach(cleanup);
const steps = answer([TASKS, HOURS], [[100, 30]]);
const env = tileEnv({ width: 480, height: 280 });
const rows = () =>
	[...screen.getByRole("table").querySelectorAll("tbody tr")].map((row) =>
		[...row.querySelectorAll("td")].map((td) => td.textContent),
	);

describe("the numbers and names read from a chart tile", () => {
	it("keeps both counts of an ungrouped funnel when the answer has three units", () => {
		const of = answer([TASKS, REVENUE, HOURS, DONE], [[100, 999, 40, 0.32]]);
		const plan = planOf(tileProps(of, "funnel"), "funnel");
		expect(plan?.draw(env).hover?.stops.map((s) => s.title)).toEqual(["Tasks", "Hours"]);
	});
	it("keeps a strictly positive continuation visible even when division underflows", () => {
		const of = answer([TASKS, HOURS], [[1e308, Number.MIN_VALUE]]);
		expect(planOf(tileProps(of, "funnel"), "funnel")?.draw(env).summary).toContain(
			"5E−322% continue",
		);
	});
	it("shows original zeros when there is no total to divide", () => {
		const of = {
			...weeklyByStatus,
			rows: weeklyByStatus.rows.map((row) => [...row.slice(0, 2), 0]),
		};
		const props = tileProps(of, "area");
		const plan = planOf(
			{ ...props, widget: { ...props.widget, display: { share: true } } },
			"area",
		);
		expect(plan?.draw(env).hover?.stops[0]?.items.map((item) => item.value)).toEqual(["0", "0"]);
	});
	it("reads the panels side by side in one row per period", () => {
		render(<MultiplesTile {...tileProps(weeklyByStatus, "multiples")} />);
		expect(rows()).toEqual([
			["7", "2"],
			["3", "1"],
		]);
	});
	it("moves to the same period in the next small multiple with one key", () => {
		render(<MultiplesTile {...tileProps(weeklyByStatus, "multiples")} />);
		const chart = screen.getByRole("group");
		fireEvent.keyDown(chart, { key: "Home" });
		fireEvent.keyDown(chart, { key: "ArrowDown" });
		expect(chart.querySelector("[aria-live]")?.textContent).toContain("Other 2");
		fireEvent.keyDown(chart, { key: "ArrowUp" });
		expect(chart.querySelector("[aria-live]")?.textContent).toContain("open 7");
	});
	it("reads a heatmap by row and column, and moves down to the same period", () => {
		render(<HeatmapTile {...tileProps(weeklyByStatus, "heatmap")} />);
		expect(rows()).toEqual([
			["7", "3"],
			["2", "1"],
		]);
		const chart = screen.getByRole("group");
		fireEvent.keyDown(chart, { key: "Home" });
		fireEvent.keyDown(chart, { key: "ArrowDown" });
		expect(chart.querySelector("[aria-live]")?.textContent).toContain("Other");
	});
	it("updates a funnel summary when the widget is renamed", () => {
		const props = tileProps(steps, "funnel");
		const { rerender } = render(<FunnelTile {...props} />);
		rerender(<FunnelTile {...props} widget={{ ...props.widget, title: "Renamed" }} />);
		expect(screen.getByRole("group").getAttribute("aria-label")).toContain("Funnel of Renamed");
	});
	it("names undated rows below the empty state when every date is missing", () => {
		const of = { ...weeklyWithNoWeek, rows: [[null, 4]] };
		render(<LineTile {...tileProps(of, "line")} />);
		expect(screen.getByText("No data for this range")).toBeDefined();
		expect(screen.getByText(/Not drawn here: No week/u)).toBeDefined();
		expect(screen.queryByRole("table")).toBeNull();
	});
	it("keeps the summary and table in a client tile measured at zero", () => {
		stubResizeObserver(0, 0);
		try {
			render(<MultiplesTile {...tileProps(weeklyByStatus, "multiples")} />);
			expect(screen.getByRole("group").getAttribute("aria-label")).toBeTruthy();
			expect(rows()).toEqual([
				["7", "2"],
				["3", "1"],
			]);
			expect(document.querySelector(".dd-c-stage svg")).toBeNull();
		} finally {
			stubResizeObserver(480, 280);
		}
	});
	it("keeps its reader table out of the layout without the dashboard theme", () => {
		render(<FunnelTile {...tileProps(steps, "funnel")} />);
		expect(screen.getByRole("table").parentElement?.style.position).toBe("absolute");
	});
});

const dates = ["2025-01-01", "2026-01-01"];
const time = {
	grain: "day" as const,
	buckets: dates.map((label) => ({
		label,
		from: label + "T00:00:00.000000Z",
		to: label.replace("01-01", "01-02") + "T00:00:00.000000Z",
	})),
};
const wide = answer(
	[
		{ ...WEEK, grain: "day" },
		{ ...TASKS, type: "float" },
	],
	dates.map((d, i) => [d, [1e308, -1e308][i] ?? 0]),
	{ time },
);

function drawWide(kind: Kind) {
	const plan = planOf(tileProps(wide, kind), kind);
	if (plan === undefined) throw new Error("Missing chart plan");
	return plan.draw(env);
}

describe("calendar and scale across a wide domain", () => {
	it.each(["line", "bar", "area", "multiples", "funnel", "heatmap"] as const)(
		"draws finite geometry and distinguishes the years in %s",
		(kind) => {
			const scene = drawWide(kind);
			expect(renderSvg(scene)).not.toMatch(/NaN|Infinity/u);
			expect(scene.hover?.stops.map((s) => s.title).join(" ")).toMatch(/2025.*2026/u);
		},
	);
});
