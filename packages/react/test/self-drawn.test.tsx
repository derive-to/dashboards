import type { Doc } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { tileKeys } from "../src/tile-keys";

const doc = {
	specVersion: 1,
	meta: { title: "Host" },
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: [
				{ widget: "chart", x: 0, y: 0, w: 6, h: 4 },
				{ widget: "note", x: 6, y: 0, w: 6, h: 4 },
			],
		},
	],
	widgets: {
		chart: { kind: "bar", title: "Chart", queries: {} },
		note: { kind: "host-note", title: "Note", queries: {} },
	},
	controls: [],
	scope: { bySource: {} },
} satisfies Doc;

describe("a widget whose renderer draws itself", () => {
	it("is never asked of the server", () => {
		const tab = doc.tabs[0] as Doc["tabs"][number];
		const keys = tileKeys({
			dashboardId: "d",
			doc,
			tab,
			picks: {},
			source: { version: 1 },
			asksNothing: (widget) => widget.kind === "host-note",
		});
		expect([...keys.keys()]).toEqual(["chart"]);
	});
});
