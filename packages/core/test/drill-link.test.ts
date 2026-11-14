import { describe, expect, it } from "vitest";
import { type DrillState, encodeView, validateModel, viewFor } from "../src/index";
import { decodeView } from "../src/schema/index";
import { model } from "./drill-model";

describe("a drill in a link", () => {
	const drill: DrillState = {
		origin: { kind: "dashboard", dashboardId: "ops", widgetId: "byStatus", picks: {} },
		entry: "m1",
		execution: "sealed-execution",
		path: ["sealed-selection"],
		view: { by: "items" },
	};

	it("round-trips in a dashboard's view, or is left out", () => {
		const picks = { status: { op: "equals" as const, values: ["open"] } };
		expect(decodeView(encodeView({ picks, drill })).view).toEqual({ picks, drill });
		expect(decodeView(encodeView({ picks, drill }, { drill: "omit" })).view).toEqual({ picks });
	});

	it("is dropped and named when its widget is gone or its text is not a drill", () => {
		const doc = { tabs: [], controls: [], widgets: {} };
		expect(viewFor(doc, { picks: {}, drill }).dropped).toEqual(["drill"]);
		expect(decodeView([["dd.drill", '{"path":1}']]).dropped).toEqual(["drill"]);
	});
});

describe("the records hint", () => {
	const withRecords = (records: object) => ({
		...model,
		sources: { ...model.sources, task: { ...model.sources.task, records } },
	});
	const codes = (records: object) =>
		validateModel(withRecords(records) as typeof model).map((i) => i.code);

	it("refuses the removed link, an unknown key, a key that is not expose or hide, and a sensitive title", () => {
		const base = { order: [], columns: ["status"] };
		expect(codes({ ...base, link: "/tasks/{id}" })).toEqual(["MODEL_SHAPE"]);
		expect(codes({ ...base, colour: "red" })).toEqual(["MODEL_SHAPE"]);
		expect(codes({ ...base, key: "hidden" })).toEqual(["HINT_INVALID"]);
		expect(codes({ ...base, title: "secret" })).toEqual(["HINT_INVALID"]);
		expect(codes({ ...base, key: "hide", title: "priority" })).toEqual([]);
		// A title alone: the columns and order keep their defaults.
		expect(codes({ title: "priority" })).toEqual([]);
	});
});
