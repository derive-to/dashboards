import { describe, expect, it } from "vitest";
import {
	type DrillState,
	encodeView,
	itemLink,
	linkTemplateIssues,
	validateModel,
	viewFor,
	withView,
} from "../src/index";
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
		expect(codes({ ...base, link: "/tasks/{id}" })).toEqual(["MODEL_FIELD_UNKNOWN"]);
		expect(codes({ ...base, colour: "red" })).toEqual(["MODEL_FIELD_UNKNOWN"]);
		expect(codes({ ...base, key: "hidden" })).toEqual(["HINT_INVALID"]);
		expect(codes({ ...base, title: "secret" })).toEqual(["HINT_INVALID"]);
		expect(codes({ ...base, key: "hide", title: "priority" })).toEqual([]);
		// A title alone: the columns and order keep their defaults.
		expect(codes({ title: "priority" })).toEqual([]);
	});
});

describe("a link template", () => {
	it("is checked by the rule its links are filled by, a key column of any name included", () => {
		expect(linkTemplateIssues("/orders/{key.order-id}", ["order-id"])).toEqual([]);
		const item = { source: "order", id: "x", key: { "order-id": "o-7" }, values: {} };
		expect(itemLink({ order: "/orders/{key.order-id}" }, item)).toBe("/orders/o-7");
		expect(linkTemplateIssues("orders/{id}", ["id"])).toHaveLength(1);
		expect(linkTemplateIssues("/orders/{nope}", ["id"])).toHaveLength(1);
		expect(linkTemplateIssues("/orders/{key.slug}", ["id"])).toHaveLength(1);
		expect(linkTemplateIssues("javascript:alert({id})", ["id"])).toHaveLength(1);
		expect(linkTemplateIssues("https://crm.example/orders/{id}", ["id"])).toEqual([]);
	});
});

describe("an address with the view in it", () => {
	it("keeps the host's own parameters and replaces only the view's", () => {
		const picks = { status: { op: "equals" as const, values: ["open"] } };
		const next = withView("?team=core&dd.tab=old&dd.f.status=%5B%5D", { tab: "main", picks });
		expect(next.get("team")).toBe("core");
		expect(next.get("dd.tab")).toBe("main");
		expect(next.getAll("dd.f.status")).toHaveLength(1);
	});
});
