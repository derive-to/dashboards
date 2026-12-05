import { type Doc, emptyDoc, newDoc, type Widget } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import * as base from "../src/builder/base";
import * as ops from "../src/builder/state";
import { startRangeOf } from "../src/Editing";
import { META } from "./fixtures";

/** A dashboard's first tab, which every dashboard has. */
const firstTab = (doc: Doc) => doc.tabs[0] as Doc["tabs"][number];

const THIRTY = { last: 30, unit: "day", includeCurrent: false } as const;
const SEVEN = { last: 7, unit: "day", includeCurrent: false } as const;

describe("a new widget's dates", () => {
	it("start where the dashboard's are, not on the builder's own 7 days", () => {
		const doc = newDoc("Mine");
		expect(doc.controls.map((c) => c.kind)).toEqual(["date_range"]);
		const tab = firstTab(doc);
		const range = startRangeOf(doc, tab);
		expect(range).toEqual(THIRTY);
		const state = ops.addMeasure(META, base.emptyBuilder(undefined, range), "task.count");
		expect(state.query?.time?.range).toEqual(THIRTY);
	});

	it("start on the range most of the tab's tiles read, where the dashboard has none", () => {
		const doc = emptyDoc("Old");
		const tab = firstTab(doc);
		const query = (range: typeof SEVEN | typeof THIRTY) => ({
			kind: "aggregate" as const,
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			time: { dimension: "task.created", range },
		});
		const widget = (range: typeof SEVEN | typeof THIRTY): Widget => ({
			kind: "number",
			title: "T",
			queries: { main: query(range) },
		});
		const placed: Doc = {
			...doc,
			widgets: { a: widget(SEVEN), b: widget(THIRTY), c: widget(THIRTY) },
			tabs: [
				{
					...tab,
					layout: ["a", "b", "c"].map((w, i) => ({ widget: w, x: 0, y: i * 2, w: 4, h: 2 })),
				},
			],
		};
		expect(startRangeOf(placed, firstTab(placed))).toEqual(THIRTY);
	});
});
