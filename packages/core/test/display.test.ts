import { describe, expect, it } from "vitest";
import {
	type CommandBody,
	type Doc,
	displayIssues,
	displayOf,
	documentDisplayIssues,
	editedDisplayIssues,
	emptyDoc,
	reduce,
	sharedDisplay,
	type Widget,
} from "../src/index";
import { toolSchemas } from "../src/schema/index";

const line: Widget = { kind: "line", title: "Tasks", queries: {} };
const start: Doc = {
	...emptyDoc("Board"),
	tabs: [{ id: "main", title: "Overview", layout: [] }],
	widgets: { byWeek: line },
};
const at = { x: 0, y: 0, w: 6, h: 3 };

describe("an option of the wrong type", () => {
	it.each([
		[
			"line",
			{ colors: "red" },
			"colors",
			"A line's colors is a colour for each series label, as text.",
		],
		[
			"bar",
			{ colors: { Done: 3 } },
			"colors",
			"A bar's colors is a colour for each series label, as text.",
		],
		["number", { empty: 0 }, "empty", "A number's empty is text."],
		[
			"table",
			{ keepDateRange: "yes" },
			"keepDateRange",
			"A table's keepDateRange is true or false.",
		],
		["list", { subtitle: "status" }, "subtitle", "A list's subtitle is a list of texts."],
		["list", { href: 7 }, "href", "A list's href is text."],
	])("is named for a %s, at the option", (kind, display, option, message) => {
		expect(displayIssues(kind, display, ["widgets", "w", "display"])).toEqual([
			{ code: "DISPLAY_INVALID", message, path: ["widgets", "w", "display", option] },
		]);
	});

	it("is named when display is not an object at all", () => {
		expect(displayIssues("line", "colors", ["display"])).toEqual([
			{ code: "DISPLAY_INVALID", message: "display is an object of options.", path: ["display"] },
		]);
	});

	it("is found in every widget of a document", () => {
		const doc = { ...start, widgets: { byWeek: { ...line, display: { colors: [] } }, ok: line } };
		expect(documentDisplayIssues(doc).map((i) => i.path.join("."))).toEqual([
			"widgets.byWeek.display.colors",
		]);
	});
});

describe("an edit that sets a display option", () => {
	const edited = (before: Doc, after: Doc) =>
		editedDisplayIssues(before, after).map((i) => i.path.join("."));
	const withDisplay = (display: Widget["display"], kind = "line"): Doc => ({
		...start,
		widgets: { byWeek: { ...line, kind, ...(display === undefined ? {} : { display }) } },
	});

	it("is named when the option it sets or changes is of the wrong type", () => {
		expect(edited(start, withDisplay({ colors: "red" }))).toEqual([
			"widgets.byWeek.display.colors",
		]);
		expect(edited(withDisplay({ empty: "None" }), withDisplay({ empty: 3 }))).toEqual([
			"widgets.byWeek.display.empty",
		]);
		const added = {
			...start,
			widgets: { ...start.widgets, more: { ...line, display: { empty: 0 } } },
		};
		expect(edited(start, added)).toEqual(["widgets.more.display.empty"]);
	});

	it("is named when it sets an option that was not there to null", () => {
		expect(edited(withDisplay({}), withDisplay({ empty: null }))).toEqual([
			"widgets.byWeek.display.empty",
		]);
	});

	it("is not named for an option it left as it was: one stored wrong never blocks another edit", () => {
		const stored = withDisplay({ colors: "red", empty: "None" });
		// The builder sends the kind and the whole display back with every save.
		expect(edited(stored, withDisplay({ colors: "red", empty: "Nothing yet" }))).toEqual([]);
		expect(edited(stored, withDisplay({ colors: "red", empty: "None" }, "bar"))).toEqual([]);
		expect(edited(stored, withDisplay({ colors: "blue", empty: "None" }))).toEqual([
			"widgets.byWeek.display.colors",
		]);
	});

	it("is applied by the reducer whatever it sets: a draft's stored commands always replay", () => {
		const add: CommandBody = {
			type: "widget.add",
			tab: "main",
			id: "old",
			widget: { ...line, display: { colors: "red", subtitle: 3 } },
			at,
		};
		const update: CommandBody = {
			type: "widget.update",
			id: "byWeek",
			kind: "list",
			display: { subtitle: "x" },
		};
		expect(reduce(start, add).ok).toBe(true);
		expect(reduce(start, update).ok).toBe(true);
	});
});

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
		expect(issuesOf("number", { value: "revenue", secondary: "m1" })).toEqual([]);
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

	it.each([
		["table", { heat: ["plan"] }, "heat"],
		["table", { bars: ["n", "d1"] }, "bars"],
		["number", { value: "m3" }, "value"],
		["number", { secondary: "plan" }, "secondary"],
	])(
		"is refused for a group, or a place the query has no value at: a %s's %o",
		(kind, display, option) => {
			expect(issuesOf(kind, display).map((found) => found.path.join("."))).toEqual([
				`widgets.w.display.${option}`,
			]);
		},
	);

	it("is not checked for a kind with no such option, or a widget with no main query", () => {
		expect(issuesOf("list", { title: "nothing" })).toEqual([]);
		expect(
			documentDisplayIssues({
				...start,
				widgets: { w: { ...line, kind: "table", display: { bars: ["anything"] } } },
			}),
		).toEqual([]);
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

describe("reading a widget's options", () => {
	it("gives each option of its type and leaves out one stored wrong", () => {
		expect(displayOf("list", { title: "name", subtitle: ["a"], meta: 3, ours: true })).toEqual({
			title: "name",
			subtitle: ["a"],
		});
		// As the renderers always read them: any text, the empty one too, and a list of any length.
		const long = Array.from({ length: 12 }, (_v, i) => `f${i}`);
		expect(displayOf("list", { subtitle: long }).subtitle).toHaveLength(12);
		expect(sharedDisplay({ empty: "" })).toEqual({ empty: "" });
		// The shared options are the two every kind takes: no kind's own option comes with them.
		expect(
			sharedDisplay({ empty: "None", keepDateRange: true, bars: ["m1"], compact: true }),
		).toEqual({ empty: "None", keepDateRange: true });
		// One colour that is not text loses that colour, not every colour.
		expect(displayOf("bar", { colors: { Done: "#0a0", Failed: null } })).toEqual({
			colors: { Done: "#0a0" },
		});
		expect(displayOf("line", line.display)).toEqual({});
		expect(displayOf("line", "colors")).toEqual({});
	});

	it("gives the options every widget takes, whatever draws it", () => {
		expect(sharedDisplay({ empty: "Nothing yet", keepDateRange: true, colors: {} })).toEqual({
			empty: "Nothing yet",
			keepDateRange: true,
		});
	});
});

describe("the display options an agent is told", () => {
	it("are the same table, as JSON Schema: each option typed and described, others left open", () => {
		const { display } = toolSchemas();
		expect(Object.keys(display)).toEqual(["number", "table", "list", "line", "bar"]);
		expect(display["line"]).toEqual({
			type: "object",
			additionalProperties: true,
			properties: {
				keepDateRange: {
					type: "boolean",
					description: "Keep the widget's own date range over the viewer's and the dashboard's.",
				},
				empty: {
					type: "string",
					description: "What the tile says when its answer has no rows.",
				},
				colors: {
					type: "object",
					additionalProperties: { type: "string" },
					description: "A colour per series, by the series' label: any CSS colour.",
				},
			},
		});
	});
});
