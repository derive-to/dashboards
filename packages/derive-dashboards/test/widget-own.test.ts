import type { Doc, StoredQuery } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, doc, fixtureOptions } from "./fixture";

// What a widget says for itself over its dashboard: the zone its days are counted in, and the
// other queries it draws beside its main one. A slice is neither's, so the server answers both.

const count: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
};
const RANGE = { from: "2026-11-01T00:00:00Z", to: "2026-11-05T00:00:00Z" };
const daily: StoredQuery = {
	...count,
	time: { dimension: "task.createdAt", range: RANGE, grain: "day" },
};
const byStatus: StoredQuery = { ...count, dimensions: [{ id: "s", member: "task.status" }] };
const widget = (queries: Record<string, StoredQuery>, display = {}) => ({
	kind: "bar",
	title: "Tasks",
	queries,
	display,
});
const widgets: Doc["widgets"] = {
	home: widget({ main: daily }),
	east: widget({ main: daily }, { calendarTimezone: "Pacific/Kiritimati" }),
	beside: widget({ main: byStatus, every: byStatus }, { compareQueries: ["every"] }),
};
const layout = Object.keys(widgets).map((id, i) => ({ widget: id, x: 0, y: i * 4, w: 6, h: 4 }));
const { handler } = deriveDashboards(
	fixtureOptions({ ...doc, widgets, tabs: [{ id: "main", title: "Overview", layout }] }).options,
);
const D = "default:tasks";
const read = async (viewer: string, ...ids: string[]) => {
	const tiles = ids.map((widgetId) => ({ widgetId }));
	return (await call("/dashboards/tiles", viewer, { dashboardId: D, tiles }, { handler })).body
		.results;
};

describe("a widget's own calendar", () => {
	it("counts its days in its own zone, and says so in its receipt", async () => {
		const [home, east] = await read("admin", "home", "east");
		expect(home).toMatchObject({ receipt: { calendar: { timezone: "UTC" } } });
		expect(east).toMatchObject({
			receipt: { calendar: { timezone: "Pacific/Kiritimati" } },
		});
		// 10:00 UTC is the next day there.
		expect(JSON.stringify(east?.rows)).toContain("2026-11-04");
		expect(JSON.stringify(home?.rows)).not.toContain("2026-11-04");
	});
});

describe("the queries a widget draws beside its main one", () => {
	it("are answered with it, each sealed for a drill of its own, under the viewer's access", async () => {
		const [[all], [own]] = await Promise.all([read("admin", "beside"), read("member", "beside")]);
		expect(all).toMatchObject({
			drill: { execution: expect.any(String) },
			comparisonSeries: [{ query: "every", answer: { drill: { execution: expect.any(String) } } }],
		});
		expect(rowCounts(all)).toEqual({ main: 2, every: 2 });
		expect(own).toHaveProperty("comparisonSeries");
		expect(JSON.stringify(own)).not.toEqual(JSON.stringify(all));
	});
});

/** How many groups each query of a tile's answer has. */
function rowCounts(tile: object | undefined) {
	const { rows, comparisonSeries } = tile as {
		rows: unknown[];
		comparisonSeries: { answer: { rows: unknown[] } }[];
	};
	return { main: rows.length, every: comparisonSeries[0]?.answer.rows.length };
}

it("neither is answered in the browser", async () => {
	const body = { dashboardId: D, widgets: ["home", "east", "beside"] };
	const { body: planned } = await call("/dashboards/slices", "admin", body, { handler });
	expect(planned).toMatchObject({
		tiles: [
			{ widgetId: "home", slice: 0 },
			{ widgetId: "east", unfit: "own" },
			{ widgetId: "beside", unfit: "own" },
		],
	});
});
