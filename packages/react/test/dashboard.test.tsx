import type { Doc, Receipt, TileResult, TilesRequest } from "@derive-dashboards/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
		{
			id: "priority",
			label: "Priority",
			kind: "filter",
			member: "task.priority",
			ops: ["equals"],
			values: "lookup",
			multi: false,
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
				rows: [
					["open", { t: "int", v: "3" }],
					[{ mark: "all" }, { t: "int", v: "3" }],
				],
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
		run: () => Promise.reject(new Error("Not in this test.")),
		memberValues: () => Promise.resolve({ values: [], more: false }),
		dashboard: (id) =>
			Promise.resolve({
				id,
				version: 0,
				document: doc,
				can: { edit: false, manage: false },
			}),
		async *tiles(request) {
			calls.push(request);
			await Promise.resolve();
			for (const [i, result] of response.results.entries()) {
				yield "error" in result ? { i, ok: false, error: result.error } : { i, ok: true, result };
			}
			yield { done: true };
		},
		controlValues: (request) =>
			Promise.resolve({
				values: request.controlId === "priority" ? ["high", "low"] : [],
				more: false,
			}),
		records: (request) =>
			Promise.resolve({
				columns: [
					{ member: "task.status", label: "Status", type: "string" },
					{ member: "task.createdAt", label: "Created at", type: "time" },
				],
				rows: [["open", "2026-11-03T10:00:00.000000Z"]],
				...(request.offset === 0 ? { next: 1 } : {}),
			}),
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

describe("messages", () => {
	it("show the host's words instead of the English defaults", async () => {
		const messages = {
			total: "Gesamt",
			rows: "Zeilen",
			reset: "Zurücksetzen",
			range: () => "Letzte 7 Tage",
		};
		render(
			<DashboardsProvider client={fakeClient([])} locale="de-DE" messages={messages}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Gesamt")).toBeTruthy();
		expect(screen.getAllByRole("button", { name: "Zeilen" }).length).toBeGreaterThan(0);
		fireEvent.click(screen.getByRole("button", { name: "Letzte 7 Tage" }));
		expect(await screen.findByRole("button", { name: "Zurücksetzen" })).toBeTruthy();
	});
});

describe("filters and rows", () => {
	it("lists a lookup control's values from the server", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("button", { name: "high" })).toBeTruthy();
		expect(screen.getByRole("group", { name: "Priority" })).toBeTruthy();
	});

	it("opens the rows behind a tile, a page at a time", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const [rows] = await screen.findAllByRole("button", { name: "Rows" });
		fireEvent.click(rows as HTMLElement);
		const dialog = await screen.findByRole("dialog", { name: "Rows behind Open tasks" });
		expect(await within(dialog).findByText(/^Nov 3, 2026, /u)).toBeTruthy();
		fireEvent.click(within(dialog).getByRole("button", { name: "Show more" }));
		await expect.poll(() => within(dialog).getAllByText("open").length).toBe(2);
	});
});

describe("formatCell", () => {
	it("formats exact values from their digits, past what a float holds", () => {
		expect(
			formatCell(
				{ t: "decimal", v: "12345678901234567.89" },
				{ type: "decimal", unit: "USD" },
				{ locale: "en-US" },
			),
		).toBe("$12,345,678,901,234,567.89");
		expect(formatCell(null)).toBe("–");
	});
});
