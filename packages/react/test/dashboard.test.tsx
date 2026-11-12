import type { Doc, Receipt, TileResult, TilesRequest } from "@derive-dashboards/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider, formatCell } from "../src/index";

const doc: Doc = {
	specVersion: 1,
	meta: { title: "Acme overview" },
	tabs: [
		{
			id: "main",
			title: "Overview",
			layout: [
				{ widget: "open", x: 0, y: 0, w: 4, h: 2 },
				{ widget: "byStatus", x: 4, y: 0, w: 8, h: 2 },
				{ widget: "revenue", x: 0, y: 2, w: 4, h: 2 },
			],
		},
	],
	widgets: {
		open: { kind: "number", title: "Open tasks", queries: {} },
		byStatus: { kind: "table", title: "By status", queries: {} },
		revenue: { kind: "number", title: "Revenue", queries: {} },
	},
	controls: [
		{
			id: "range",
			label: "Created",
			kind: "date_range",
			presets: [{ last: 7, unit: "day", includeCurrent: true }],
		},
		{
			id: "status",
			label: "Status",
			kind: "filter",
			member: "task.status",
			ops: ["equals", "in"],
			values: ["open", "done"],
			multi: true,
		},
	],
	scope: { bySource: {} },
};

const receipt: Receipt = {
	queryHash: "0",
	provider: "builtin",
	trust: "builtin",
	sources: ["task"],
	answeredBy: "base",
	cache: "off",
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	dataThrough: "2026-11-11T00:00:00Z",
	computedAt: "2026-11-11T00:00:00Z",
	consistency: "snapshot",
	durationMs: 1,
	rowsReturned: 1,
	filter: { all: [] },
	coverage: { applied: [], dropped: [] },
	warnings: [],
};

function fakeClient(calls: TilesRequest[]): DashboardsClient {
	const response: { results: TileResult[] } = {
		results: [
			{
				widgetId: "open",
				columns: [{ as: "m1", label: "Open", type: "int" }],
				rows: [[{ t: "int", v: "1234" }]],
				status: "complete",
				receipt,
			},
			{
				widgetId: "byStatus",
				columns: [
					{ as: "d1", label: "Status", type: "string" },
					{ as: "m1", label: "Tasks", type: "int" },
				],
				rows: [["open", { t: "int", v: "3" }]],
				totals: [[{ t: "int", v: "3" }]],
				status: "complete",
				receipt,
			},
			{
				widgetId: "revenue",
				error: { code: "FORBIDDEN", message: "Only admins can see revenue." },
			},
		],
	};
	return {
		meta: () => Promise.resolve({ sources: [], dashboards: [] }),
		dashboard: (id) => Promise.resolve({ id, version: 0, document: doc }),
		async *tiles(request) {
			calls.push(request);
			await Promise.resolve();
			for (const [i, result] of response.results.entries()) {
				yield "error" in result ? { i, ok: false, error: result.error } : { i, ok: true, result };
			}
			yield { done: true };
		},
	};
}

afterEach(cleanup);

describe("<Dashboard>", () => {
	it("draws each tile's answer, a refusal on its own tile, and sends picks", async () => {
		const calls: TilesRequest[] = [];
		render(
			<DashboardsProvider client={fakeClient(calls)} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Acme overview")).toBeTruthy();
		expect(await screen.findByText("1,234")).toBeTruthy();
		expect(screen.getByText("Total")).toBeTruthy();
		expect(screen.getByRole("alert").textContent).toBe("Only admins can see revenue.");
		fireEvent.click(screen.getByRole("button", { name: "done" }));
		fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));
		await screen.findByRole("button", { name: "Reset" });
		await expect
			.poll(() => calls.at(-1)?.picks)
			.toEqual({
				status: { op: "equals", values: ["done"] },
				range: { last: 7, unit: "day", includeCurrent: true },
			});
	});
});

describe("formatCell", () => {
	it("formats exact values from their digits, past what a float holds", () => {
		expect(
			formatCell(
				{ t: "decimal", v: "12345678901234567.89" },
				{ as: "m1", label: "", type: "decimal", unit: "USD" },
				"en-US",
			),
		).toBe("$12,345,678,901,234,567.89");
		expect(formatCell(null)).toBe("–");
	});
});
