import { describe, expect, it } from "vitest";
import { repairLayout } from "../src/document/layout";
import { type Doc, emptyDoc } from "../src/index";
import { loadDocument } from "../src/schema/index";

const widget = (title: string) => ({
	kind: "number",
	title,
	queries: {
		main: {
			kind: "aggregate" as const,
			source: "job",
			measures: [{ id: "n", measure: "job.count" }],
		},
	},
});

function withLayout(layout: Doc["tabs"][number]["layout"], widgets = ["a", "b"]): Doc {
	const doc = emptyDoc("Jobs");
	return {
		...doc,
		widgets: Object.fromEntries(widgets.map((w) => [w, widget(w)])),
		tabs: [{ id: "main", title: "Overview", layout }],
	};
}

describe("loading a stored document", () => {
	it("refuses a key it does not know, naming it; a plugin's data in ext is kept as it is", () => {
		// A key one level off (a `lock` at the root) would otherwise be dropped and the dashboard run
		// unlocked. A newer writer that adds a key raises specVersion (DOCUMENT_TOO_NEW below).
		const doc = withLayout([{ widget: "a", x: 0, y: 0, w: 6, h: 4 }], ["a"]);
		expect(loadDocument({ ...doc, futureKey: { kept: true } })).toMatchObject({
			ok: false,
			issues: [
				{
					code: "DOCUMENT_INVALID",
					path: ["futureKey"],
					message: expect.stringContaining('"futureKey"'),
				},
			],
		});
		const ext = { plugin: { v: 2, anything: { kept: true } } };
		expect(loadDocument({ ...doc, ext })).toMatchObject({ ok: true, doc: { ext } });
	});

	it("refuses a document a newer library wrote, and names every problem in an invalid one", () => {
		expect(loadDocument({ specVersion: 2 })).toMatchObject({
			ok: false,
			issues: [{ code: "DOCUMENT_TOO_NEW", path: ["specVersion"] }],
		});
		const invalid = loadDocument({ ...emptyDoc("Jobs"), meta: { title: "" }, tabs: [] });
		expect(invalid).toMatchObject({
			ok: false,
			issues: [{ path: ["meta", "title"] }, { path: ["tabs"] }],
		});
	});

	it("fills in what has one obvious default: a one-number document is its title and widget", () => {
		const range = { last: 7, unit: "day" };
		const main = { ...widget("a").queries.main, time: { dimension: "job.at", range } };
		const loaded = loadDocument({
			meta: { title: "Jobs" },
			widgets: { a: { ...widget("a"), queries: { main } } },
		});
		expect(loaded).toMatchObject({
			ok: true,
			doc: {
				specVersion: 1,
				tabs: [{ id: "main", title: "Overview", layout: [{ widget: "a", x: 0, y: 0 }] }],
				controls: [],
				scope: { bySource: {} },
				widgets: {
					a: { queries: { main: { time: { range: { ...range, includeCurrent: false } } } } },
				},
			},
		});
		const scoped = loadDocument({
			meta: { title: "Jobs" },
			widgets: {},
			scope: { timezone: "UTC" },
		});
		expect(scoped).toMatchObject({ ok: true, doc: { scope: { bySource: {}, timezone: "UTC" } } });
	});

	it("brings an older document up one step at a time", () => {
		const v0 = { ...emptyDoc("Jobs"), specVersion: 0, name: "Jobs" };
		const loaded = loadDocument(v0, [
			{ from: 0, up: ({ name: _name, ...rest }) => ({ ...rest, meta: { title: "Upgraded" } }) },
		]);
		expect(loaded).toMatchObject({
			ok: true,
			upgraded: true,
			doc: { specVersion: 1, meta: { title: "Upgraded" } },
		});
	});
});

describe("repairing a layout", () => {
	it("leaves a valid layout as it was", () => {
		const doc = withLayout([
			{ widget: "a", x: 0, y: 0, w: 6, h: 4 },
			{ widget: "b", x: 6, y: 0, w: 6, h: 4 },
		]);
		expect(repairLayout(doc)).toEqual(doc);
	});

	it("moves an overlapping widget down and fits sizes inside the grid", () => {
		const doc = withLayout([
			{ widget: "a", x: 0, y: 0, w: 8, h: 4 },
			{ widget: "b", x: 10, y: 1, w: 30, h: 0 },
		]);
		expect(repairLayout(doc).tabs[0]?.layout).toEqual([
			{ widget: "a", x: 0, y: 0, w: 8, h: 4 },
			{ widget: "b", x: 0, y: 4, w: 12, h: 1 },
		]);
	});

	it("drops items for missing or repeated widgets and adds a widget on no tab at the bottom", () => {
		const doc = withLayout(
			[
				{ widget: "a", x: 0, y: 0, w: 6, h: 4 },
				{ widget: "a", x: 6, y: 0, w: 6, h: 4 },
				{ widget: "gone", x: 0, y: 4, w: 6, h: 4 },
			],
			["a", "b"],
		);
		expect(repairLayout(doc).tabs[0]?.layout).toEqual([
			{ widget: "a", x: 0, y: 0, w: 6, h: 4 },
			{ widget: "b", x: 0, y: 4, w: 3, h: 2 },
		]);
	});

	it("sizes a widget on no tab by its kind: a number small, anything else half the width", () => {
		const doc = withLayout([], ["a", "b"]);
		const line = { ...widget("c"), kind: "line" };
		const layout = repairLayout({ ...doc, widgets: { ...doc.widgets, c: line } }).tabs[0]?.layout;
		expect(layout).toEqual([
			{ widget: "a", x: 0, y: 0, w: 3, h: 2 },
			{ widget: "b", x: 3, y: 0, w: 3, h: 2 },
			{ widget: "c", x: 6, y: 0, w: 6, h: 4 },
		]);
	});
});
