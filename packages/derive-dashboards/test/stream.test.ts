import { describe, expect, it } from "vitest";
import { call, dash } from "./fixture";

describe("tiles by reference", () => {
	it("streams one line per tile, then done", async () => {
		const response = await dash.handler(
			new Request("http://app.test/api/dashboards/dashboards/tiles", {
				method: "POST",
				headers: { "x-viewer": "admin" },
				body: JSON.stringify({
					dashboardId: "default:tasks",
					tiles: [{ widgetId: "byStatus" }, { widgetId: "nope" }],
				}),
			}),
		);
		expect(response.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
		const lines = (await response.text())
			.trim()
			.split("\n")
			.map((l): unknown => JSON.parse(l));
		expect(lines).toHaveLength(3);
		expect(lines).toContainEqual({
			i: 1,
			ok: false,
			error: { code: "TILE_UNKNOWN", message: 'There is no widget "nope".' },
		});
		expect(lines).toContainEqual(expect.objectContaining({ i: 0, ok: true }));
		expect(lines.at(-1)).toEqual({ done: true });
	});

	it("answers one tile as JSON, and refuses an unknown one with its code", async () => {
		const one = await call("/dashboards/tile", "member", {
			dashboardId: "default:tasks",
			widgetId: "byStatus",
		});
		expect(one.body).toMatchObject({
			rows: [
				["done", { t: "int", v: "1" }],
				["open", { t: "int", v: "1" }],
			],
		});
		expect(
			await call("/dashboards/tile", "member", { dashboardId: "default:tasks", widgetId: "nope" }),
		).toMatchObject({ status: 400, body: { error: { code: "TILE_UNKNOWN" } } });
	});

	it("gives every answer a receipt of what was read and under which filter", async () => {
		const one = await call("/dashboards/tile", "admin", {
			dashboardId: "default:tasks",
			widgetId: "byStatus",
			picks: { status: { op: "equals", values: ["open"] } },
		});
		expect(one.body).toMatchObject({
			status: "complete",
			receipt: {
				provider: "builtin",
				trust: "builtin",
				sources: ["task"],
				answeredBy: "base",
				calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
				rowsReturned: 1,
				filter: { all: [{ member: "task.status", op: "equals", values: ["open"] }] },
				coverage: { applied: ["status"], dropped: [] },
				warnings: [],
			},
		});
		expect(one.body).toHaveProperty("receipt.queryHash", expect.stringMatching(/^[0-9a-f]{64}$/u));
	});
});
