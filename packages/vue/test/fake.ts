import type { Doc, Receipt } from "@derive-to/dashboards-core";
import type { DashboardsClient } from "@derive-to/dashboards-react/client";

/** A dashboard of two tabs with one number on each: a reader sees no tab with nothing on it. */
export const doc: Doc = {
	specVersion: 1,
	meta: { title: "Acme overview" },
	tabs: [
		{ id: "main", title: "Overview", layout: [{ widget: "open", x: 0, y: 0, w: 4, h: 2 }] },
		{ id: "more", title: "Delivery", layout: [{ widget: "open", x: 0, y: 0, w: 4, h: 2 }] },
	],
	widgets: { open: { kind: "number", title: "Open tasks", queries: {} } },
	controls: [],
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

const refuse = () => Promise.reject(new Error("Not in this test."));

/** What a fake client was asked, by the name of what it was asked for. */
export type Asked = { dashboards: string[]; lists: number };

/**
 * A client that answers for that dashboard, under any id, and for a list of two. `asked`
 * records what it was asked; `edit` says whether the viewer may edit.
 */
export function fakeClient(asked: Asked, document: Doc = doc, edit = false): DashboardsClient {
	return {
		contextKey: "absent",
		withContext() {
			return this;
		},
		meta: () => Promise.resolve({ sources: [], dashboards: [] }),
		schemas: refuse,
		queryRun: refuse,
		memberValues: () => Promise.resolve({ values: [], more: false }),
		getDashboard: (id) => {
			asked.dashboards.push(id);
			return Promise.resolve({ id, version: 1, document, can: { edit, manage: false } });
		},
		async *tiles() {
			await Promise.resolve();
			yield {
				i: 0,
				ok: true,
				result: {
					widgetId: "open",
					columns: [{ id: "m1", role: "measure", label: "Open", type: "int" }],
					rows: [[{ t: "int", v: "1234" }]],
					status: "complete",
					receipt,
				},
			};
			yield { done: true };
		},
		controlValues: () => Promise.resolve({ values: [], more: false }),
		startDraft: refuse,
		newDashboard: refuse,
		applyDraft: refuse,
		publishDraft: refuse,
		discardDraft: refuse,
		listDashboards: () => {
			asked.lists += 1;
			return Promise.resolve({
				dashboards: [
					{ id: "default:overview", title: "Overview", version: 1 },
					{ id: "default:delivery", title: "Delivery", version: 1 },
				],
				can: { create: false },
			});
		},
		versions: () => Promise.resolve({ versions: [] }),
		restore: refuse,
		undoDraft: refuse,
		previewDraft: refuse,
		rebaseDraft: refuse,
		version: refuse,
		drill: refuse,
		records: refuse,
	};
}

/** Nothing asked yet. */
export const nothingAsked = (): Asked => ({ dashboards: [], lists: 0 });
