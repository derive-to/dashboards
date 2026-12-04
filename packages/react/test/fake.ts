import type { Doc, DrillBody, Receipt, TileResult, TilesRequest } from "@derive-to/dashboards-core";
import type { DashboardsClient } from "../src/index";
import { fakeDrill } from "./fake-drill";

/** The dashboard the component tests draw, and a client that answers for it. */
export const doc: Doc = {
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

export const receipt: Receipt = {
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

export function fakeClient(calls: TilesRequest[], drills: DrillBody[] = []): DashboardsClient {
	const response: { results: TileResult[] } = {
		results: [
			{
				widgetId: "open",
				columns: [{ id: "m1", role: "measure", label: "Open", type: "int" }],
				rows: [[{ t: "int", v: "1234" }]],
				compare: {
					rows: [[{ t: "int", v: "1000" }]],
					range: { from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" },
				},
				status: "complete",
				receipt,
				drill: {
					execution: "exec",
					answer: "num",
					previous: { answer: "before" },
					reason: "Only the first rows open.",
				},
			},
			{
				widgetId: "byStatus",
				columns: [
					{ id: "d1", role: "dimension", label: "Status", type: "string" },
					{ id: "m1", role: "measure", label: "Tasks", type: "int" },
				],
				rows: [
					["open", { t: "int", v: "3" }],
					[{ mark: "all" }, { t: "int", v: "3" }],
				],
				status: "complete",
				receipt,
				drill: { execution: "exec", answer: "status" },
			},
			{
				widgetId: "revenue",
				error: { code: "FORBIDDEN", message: "Only admins can see revenue." },
			},
		],
	};
	return {
		contextKey: "absent",
		withContext() {
			return this;
		},
		meta: () => Promise.resolve({ sources: [], dashboards: [] }),
		schemas: () => Promise.reject(new Error("Not in this test.")),
		queryRun: () => Promise.reject(new Error("Not in this test.")),
		memberValues: () => Promise.resolve({ values: [], more: false }),
		getDashboard: (id) =>
			Promise.resolve({
				id,
				version: 0,
				document: doc,
				can: { edit: false, manage: false },
			}),
		async *tiles(request) {
			calls.push(request);
			await Promise.resolve();
			for (const [i, tile] of request.tiles.entries()) {
				const result = response.results.find((r) => r.widgetId === tile.widgetId);
				if (result === undefined) continue;
				yield "error" in result ? { i, ok: false, error: result.error } : { i, ok: true, result };
			}
			yield { done: true };
		},
		controlValues: (request) =>
			Promise.resolve({
				values: request.controlId === "priority" ? ["high", "low"] : [],
				more: false,
			}),
		startDraft: () => Promise.reject(new Error("Not in this test.")),
		newDashboard: () => Promise.reject(new Error("Not in this test.")),
		applyDraft: () => Promise.reject(new Error("Not in this test.")),
		publishDraft: () => Promise.reject(new Error("Not in this test.")),
		discardDraft: () => Promise.reject(new Error("Not in this test.")),
		listDashboards: () => Promise.resolve({ dashboards: [], can: { create: false } }),
		versions: () => Promise.resolve({ versions: [] }),
		restore: () => Promise.reject(new Error("Not in this test.")),
		undoDraft: () => Promise.reject(new Error("Not in this test.")),
		previewDraft: () => Promise.reject(new Error("Not in this test.")),
		rebaseDraft: () => Promise.reject(new Error("Not in this test.")),
		version: () => Promise.reject(new Error("Not in this test.")),
		drill: (body) => fakeDrill(body, drills),
		records: (request) =>
			Promise.resolve({
				columns: [
					{ member: "task.status", label: "Status", type: "string" },
					{ member: "task.createdAt", label: "Created at", type: "time" },
				],
				rows: [["open", "2026-11-03T10:00:00.000000Z"]],
				...(request.after === undefined ? { next: "page-2" } : {}),
			}),
	};
}
