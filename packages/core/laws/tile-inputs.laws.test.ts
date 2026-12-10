import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonical, composeTile, type Doc, type Picks, tileInputs } from "../src/index";
import { deriveModel } from "../test/fixtures/derive-model";

/**
 * `tileInputs` is all composing a tile reads from the document: any two documents that agree
 * on it compose the same tile for the same picks. So a client that keys answers by it never
 * shows a stale answer. Checked on every pair of documents made from a base by any set of
 * edits, some of which change the tile and some of which do not.
 */

const base = (): Doc => ({
	specVersion: 1,
	meta: { title: "Jobs" },
	tabs: [{ id: "main", title: "Overview", layout: [] }],
	widgets: {
		jobs: {
			kind: "line",
			title: "Jobs",
			queries: {
				main: {
					kind: "aggregate",
					source: "job",
					measures: [{ id: "n", measure: "job.count" }],
					time: {
						dimension: "job.createdAt",
						grain: "day",
						range: { last: 7, unit: "day", includeCurrent: true },
					},
				},
			},
		},
		other: { kind: "number", title: "Other", queries: {} },
	},
	controls: [
		{ id: "range", label: "Range", kind: "date_range", presets: [] },
		{
			id: "status",
			label: "Status",
			kind: "filter",
			member: "job.status",
			ops: ["equals", "in"],
			values: ["done", "failed"],
			multi: true,
		},
	],
	scope: { bySource: {} },
});

const job = (d: Doc) => d.widgets.jobs ?? { kind: "line", title: "", queries: {} };

/** Edits by name: the first four change no tile, the rest may. */
const EDITS: Record<string, (d: Doc) => unknown> = {
	retitle: (d) => Object.assign(job(d), { title: "Renamed" }),
	colour: (d) => Object.assign(job(d), { display: { ...job(d).display, colour: "red" } }),
	otherWidget: (d) => Object.assign(d.widgets, { other: { ...d.widgets.other, title: "X" } }),
	meta: (d) => Object.assign(d, { meta: { title: "Ops" } }),
	kind: (d) => Object.assign(job(d), { kind: "bar" }),
	keep: (d) => Object.assign(job(d), { display: { ...job(d).display, keepDateRange: true } }),
	keepFilters: (d) => Object.assign(job(d), { display: { ...job(d).display, keepFilters: true } }),
	scopeRange: (d) =>
		Object.assign(d.scope, { dateRange: { last: 90, unit: "day", includeCurrent: true } }),
	scopeFilter: (d) =>
		Object.assign(d.scope.bySource, {
			job: { id: "f", member: "job.status", op: "equals", values: ["done"] },
		}),
	lock: (d) =>
		Object.assign(d.scope, {
			lock: [
				{
					id: "l",
					on: "agent",
					filter: { id: "x", member: "agent.name", op: "equals", values: ["w"] },
				},
			],
		}),
	query: (d) =>
		Object.assign(job(d).queries, {
			main: { ...job(d).queries.main, measures: [{ id: "n", measure: "job.spend" }] },
		}),
	controls: (d) => Object.assign(d, { controls: d.controls.slice(0, 1) }),
};

const docOf = (edits: readonly string[]) => {
	const d = base();
	for (const name of edits) EDITS[name]?.(d);
	return d;
};

const edits = fc.subarray(Object.keys(EDITS));
const picks = fc.constantFrom<Picks>(
	{},
	{ range: { last: 30, unit: "day", includeCurrent: true } },
	{ status: { op: "in", values: ["done"] } },
);

/** The tile as it runs: its query, lock and coverage; a refusal is its error code. */
function tile(doc: Doc, p: Picks): string {
	try {
		const { query, lock, coverage, aliasToId } = composeTile({
			model: deriveModel,
			doc,
			widgetId: "jobs",
			picks: p,
		});
		return canonical({ query, lock, coverage, aliasToId, seriesDrill: job(doc).kind === "line" });
	} catch (error) {
		return canonical({ refused: error instanceof Error ? error.message : "?" });
	}
}

describe("tileInputs", () => {
	it("decides the tile: documents that agree on it compose the same tile", () => {
		fc.assert(
			fc.property(edits, edits, picks, (ea, eb, p) => {
				const [a, b] = [docOf(ea), docOf(eb)];
				const same = canonical(tileInputs(a, "jobs")) === canonical(tileInputs(b, "jobs"));
				// Same inputs must mean the same tile; different tiles must mean different inputs.
				expect(same && tile(a, p) !== tile(b, p)).toBe(false);
			}),
			{ numRuns: 1000 },
		);
	});

	it("ignores a title, a renderer option, another widget and the dashboard's title", () => {
		const edited = docOf(["retitle", "colour", "otherWidget", "meta"]);
		expect(tileInputs(edited, "jobs")).toEqual(tileInputs(base(), "jobs"));
	});

	it("sees keeping the date range, which changes the answer under a picked range", () => {
		const range: Picks = { range: { last: 30, unit: "day", includeCurrent: true } };
		expect(tileInputs(docOf(["keep"]), "jobs")).not.toEqual(tileInputs(base(), "jobs"));
		expect(tile(docOf(["keep"]), range)).not.toBe(tile(base(), range));
	});
});
