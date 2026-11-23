import type { Widget } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import * as b from "../src/builder/base";
import * as ops from "../src/builder/state";
import { META } from "./fixtures";

/** A widget made in code, with what the builder does not edit: colors, a second query, a plugin field. */
const advanced = {
	kind: "line",
	title: "Tasks",
	queries: {
		main: { kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.count" }] },
		compare: { kind: "aggregate", source: "task", measures: [{ id: "h", measure: "task.hours" }] },
	},
	display: { colors: { Tasks: "#7c3aed" }, keepDateRange: true },
	plugin: { annotations: ["launch"] },
} as unknown as Widget;

describe("editing a widget in the builder", () => {
	it("saves it unchanged when nothing was changed", () => {
		expect(b.widgetOf(b.emptyBuilder(advanced))).toEqual(advanced);
	});

	it("changes only the title, kind and main query, keeping the rest", () => {
		const edited = ops.addMeasure(
			META,
			b.setKind(META, b.emptyBuilder(advanced), "bar"),
			"task.hours",
		);
		const saved = b.widgetOf(edited);
		expect(saved).toMatchObject({
			kind: "bar",
			display: advanced.display,
			queries: { compare: advanced.queries["compare"] },
			plugin: { annotations: ["launch"] },
		});
		expect(saved?.queries["main"]?.measures.map((m) => m.measure)).toEqual([
			"task.count",
			"task.hours",
		]);
	});

	it("says what it keeps without editing", () => {
		expect(b.keptAside(b.emptyBuilder(advanced))).toEqual({
			display: true,
			queries: ["compare"],
			fields: ["plugin"],
		});
		expect(b.keptAside(b.emptyBuilder())).toEqual({ display: false, queries: [], fields: [] });
	});
});
