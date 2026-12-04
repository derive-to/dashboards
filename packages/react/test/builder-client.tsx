import type { QueryAnswer, Receipt, WireQuery } from "@derive-to/dashboards-core";
import type { DashboardsClient } from "../src/index";
import { META } from "./fixtures";

// The preview reads the zone its answer's days are cut in off the receipt, to write times in.
const receipt = {
	calendar: { timezone: "America/New_York", weekStart: 1, fiscalYearStartMonth: 1 },
} as Receipt;

/** Answers every query with one row per group, so the preview has something to draw. */
export function client(runs: WireQuery[]): DashboardsClient {
	const answer = (query: WireQuery): QueryAnswer => {
		const grouped = (query.dimensions ?? []).length > 0;
		const columns = [
			...(query.dimensions ?? []).map((d) => ({
				id: d.id,
				role: "dimension" as const,
				label: d.member,
				type: "string" as const,
			})),
			...query.measures.map((m) => ({
				id: m.id,
				role: "measure" as const,
				label: m.measure,
				type: "int" as const,
			})),
			...(query.calc ?? []).map((c) => ({
				id: c.id,
				role: "calc" as const,
				label: c.label ?? c.id,
				type: "decimal" as const,
				...(c.format === undefined ? {} : { format: c.format }),
			})),
		];
		const values = [
			...query.measures.map(() => ({ t: "int" as const, v: "7" })),
			...(query.calc ?? []).map(() => ({ t: "decimal" as const, v: "50.000000" })),
		];
		const rows = grouped
			? [
					["done", ...values],
					["open", ...values],
				]
			: [values];
		return { columns, rows, status: "complete", receipt };
	};
	const fake: DashboardsClient = {
		contextKey: "absent",
		withContext: () => fake,
		meta: () => Promise.resolve(META),
		schemas: () => Promise.reject(new Error("Not in this test.")),
		queryRun: (query) => {
			runs.push(query);
			return Promise.resolve(answer(query));
		},
		memberValues: () => Promise.resolve({ values: ["done", "open"], more: false }),
		getDashboard: () => Promise.reject(new Error("unused")),
		tiles: () => ({
			[Symbol.asyncIterator]: () => ({
				next: () => Promise.resolve({ done: true, value: undefined }),
			}),
		}),
		controlValues: () => Promise.resolve({ values: [], more: false }),
		records: () => Promise.reject(new Error("unused")),
		drill: () => Promise.reject(new Error("unused")),
		undoDraft: () => Promise.reject(new Error("unused")),
		previewDraft: () => Promise.reject(new Error("unused")),
		rebaseDraft: () => Promise.reject(new Error("unused")),
		version: () => Promise.reject(new Error("unused")),
		startDraft: () => Promise.reject(new Error("unused")),
		newDashboard: () => Promise.reject(new Error("unused")),
		applyDraft: () => Promise.reject(new Error("unused")),
		publishDraft: () => Promise.reject(new Error("unused")),
		discardDraft: () => Promise.reject(new Error("unused")),
		listDashboards: () => Promise.resolve({ dashboards: [], can: { create: false } }),
		versions: () => Promise.resolve({ versions: [] }),
		restore: () => Promise.reject(new Error("Not in this test.")),
	};
	return fake;
}
