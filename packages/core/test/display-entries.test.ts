import { describe, expect, it } from "vitest";
import {
	type Doc,
	documentDisplayIssues,
	editedDisplayIssues,
	emptyDoc,
	type Widget,
} from "../src/index";

// A display option that names a value of the widget's query (which entry a number shows, which
// columns of a table draw a bar): one case for each way a name is right or wrong.

const line: Widget = { kind: "line", title: "Tasks", queries: {} };
const start: Doc = {
	...emptyDoc("Board"),
	tabs: [{ id: "main", title: "Overview", layout: [] }],
	widgets: { byWeek: line },
};

describe("an option that names a value of the widget's query", () => {
	const queried: Widget = {
		kind: "table",
		title: "By plan",
		queries: {
			main: {
				kind: "aggregate",
				source: "orders",
				dimensions: [{ id: "plan", member: "plan" }],
				measures: [
					{ id: "n", measure: "count" },
					{ id: "revenue", measure: "revenue" },
				],
				calc: [{ id: "rate", formula: { ref: "n" } }],
			},
		},
	};
	const issuesOf = (kind: string, display: NonNullable<Widget["display"]>) =>
		documentDisplayIssues({ ...start, widgets: { w: { ...queried, kind, display } } });

	it("may name a measure or a calc by its own id, or by the id its column has in an answer", () => {
		expect(issuesOf("table", { bars: ["n", "m2"], heat: ["rate", "c1"] })).toEqual([]);
		expect(issuesOf("number", { value: "revenue", secondary: "m1", full: true })).toEqual([]);
		expect(issuesOf("number", { value: "n", target: "rate" })).toEqual([]);
		expect(issuesOf("number", { target: "c1" })).toEqual([]);
		expect(issuesOf("bar", { against: "revenue" })).toEqual([]);
		expect(issuesOf("bar", { around: "rate", goal: true, namesInside: true })).toEqual([]);
		expect(issuesOf("line", { around: "c1", between: ["n", "m2"] })).toEqual([]);
		expect(
			issuesOf("interval", {
				low: "n",
				high: "m2",
				reference: "c1",
				intervalLabel: "95% interval",
			}),
		).toEqual([]);
	});

	it("is refused for a name that is no value of the query, with the names it could be", () => {
		expect(issuesOf("table", { bars: ["revnue"] })).toEqual([
			{
				code: "DISPLAY_INVALID",
				message:
					'A table\'s bars names "revnue", which is not a value of its query. Its values are: n, revenue, rate, m1, m2, c1.',
				path: ["widgets", "w", "display", "bars"],
			},
		]);
	});

	it("names each value once, a measure whose own id is its column's id too", () => {
		const main = { ...queried.queries["main"], measures: [{ id: "m1", measure: "count" }] };
		const own: Widget = { ...queried, kind: "bar", queries: { main } as never };
		const [issue] = documentDisplayIssues({
			...start,
			widgets: { w: { ...own, display: { against: "x" } } },
		});
		expect(issue?.message).toMatch(/Its values are: m1, rate, c1\.$/u);
	});

	it.each([
		["bar", { against: "plan" }, "against"],
		["bar", { around: "plan" }, "around"],
		["line", { around: "d1" }, "around"],
		["line", { between: ["n", "plan"] }, "between"],
		["table", { heat: ["plan"] }, "heat"],
		["table", { bars: ["n", "d1"] }, "bars"],
		["number", { value: "m3" }, "value"],
		["number", { secondary: "plan" }, "secondary"],
		["number", { target: "plan" }, "target"],
		["number", { target: "c2" }, "target"],
		["interval", { low: "plan" }, "low"],
		["interval", { high: "m3" }, "high"],
		["interval", { reference: "d1" }, "reference"],
	])(
		"is refused for a group, or a place the query has no value at: a %s's %o",
		(kind, display, option) => {
			expect(issuesOf(kind, display).map((found) => found.path.join("."))).toEqual([
				`widgets.w.display.${option}`,
			]);
		},
	);

	it("is read as a renderer reads it, an entry's own id first: a group whose id is a value's place is no value", () => {
		const main = queried.queries["main"];
		const clash: Widget = {
			...queried,
			kind: "number",
			queries: { main: { ...main, dimensions: [{ id: "m1", member: "plan" }] } as never },
			display: { value: "m1" },
		};
		expect(
			documentDisplayIssues({ ...start, widgets: { w: clash } }).map((found) =>
				found.path.join("."),
			),
		).toEqual(["widgets.w.display.value"]);
	});

	it("is not checked for a kind with no such option, or a widget with no main query", () => {
		expect(issuesOf("list", { title: "nothing" })).toEqual([]);
		expect(
			documentDisplayIssues({
				...start,
				widgets: { w: { ...line, kind: "table", display: { bars: ["anything"] } } },
			}),
		).toEqual([]);
	});

	it("does not keep a value selection when the id now identifies a group", () => {
		const display = { bars: ["revenue"] };
		const before = { ...start, widgets: { w: { ...queried, display } } };
		const next = {
			kind: "aggregate" as const,
			source: "orders",
			dimensions: [{ id: "revenue", member: "plan" }],
			measures: [{ id: "n", measure: "count" }],
		};
		const after = { ...start, widgets: { w: { ...queried, display, queries: { main: next } } } };
		expect(editedDisplayIssues(before, after)).toMatchObject([
			{ code: "DISPLAY_INVALID", path: ["widgets", "w", "display", "bars"] },
		]);
	});

	it("is refused when an edit sets it, and left alone when the edit sets something else", () => {
		const doc = (widget: Widget): Doc => ({ ...start, widgets: { w: widget } });
		const paths = (before: Doc, after: Doc) =>
			editedDisplayIssues(before, after).map((found) => found.path.join("."));
		const wrong = { ...queried, display: { bars: ["gone"] } };
		expect(paths(doc(queried), doc(wrong))).toEqual(["widgets.w.display.bars"]);
		expect(
			paths(doc(wrong), doc({ ...queried, display: { bars: ["gone"], compact: true } })),
		).toEqual([]);
	});
});
