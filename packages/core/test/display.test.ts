import { describe, expect, it } from "vitest";
import { DISPLAY_HELP, displayIssues } from "../src/document/display";
import {
	type CommandBody,
	type Doc,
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
		["number", { target: 500 }, "target", "A number's target is text."],
		["bar", { goal: "yes" }, "goal", "A bar's goal is true or false."],
		["bar", { around: 3 }, "around", "A bar's around is text."],
		["bar", { namesInside: 1 }, "namesInside", "A bar's namesInside is true or false."],
		["bar", { shade: "on" }, "shade", "A bar's shade is true or false."],
		["line", { around: ["c1"] }, "around", "A line's around is text."],
		["line", { between: "m1" }, "between", "A line's between is a list of texts."],
		["multiples", { columns: "yes" }, "columns", "A multiples's columns is true or false."],
		[
			"table",
			{ keepDateRange: "yes" },
			"keepDateRange",
			"A table's keepDateRange is true or false.",
		],
		["list", { subtitle: "status" }, "subtitle", "A list's subtitle is a list of texts."],
		[
			"list",
			{ href: 7 },
			"href",
			'A list\'s href is a path on this site, starting with one "/" ("/tasks/{id}").',
		],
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

describe("an option a built-in kind does not take", () => {
	const withDisplay = (kind: string, display: Record<string, unknown>): Doc => ({
		...start,
		widgets: { w: { ...line, kind, display } },
	});

	it("is named in a document with the option it most likely meant", () => {
		expect(documentDisplayIssues(withDisplay("bar", { agaist: "goal" }))).toEqual([
			{
				code: "DISPLAY_INVALID",
				message:
					'A bar has no option "agaist". Did you mean "against"? Its options are keepDateRange, keepFilters, empty, calendarTimezone, compareQueries, colors, against, goal, around, namesInside, shade, striped, valueLabels.',
				path: ["widgets", "w", "display", "agaist"],
			},
		]);
	});

	it("is left alone for a kind of the host's own, and by an edit", () => {
		expect(documentDisplayIssues(withDisplay("gauge", { agaist: "goal" }))).toEqual([]);
		expect(editedDisplayIssues(start, withDisplay("bar", { agaist: "goal" }))).toEqual([]);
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
		expect(displayOf("line", line.display)).toEqual({});
		expect(displayOf("line", "colors")).toEqual({});
	});
});

describe("the display options an agent is told", () => {
	it("are the same table, as JSON Schema: each option typed and described, others left open", () => {
		const { display } = toolSchemas();
		expect(Object.keys(display)).toEqual([
			"number",
			"table",
			"list",
			"line",
			"bar",
			"area",
			"multiples",
			"heatmap",
			"funnel",
			"parts",
			"density",
			"scatter",
			"slope",
			"interval",
			"calendar",
			"chord",
			"loom",
		]);
		expect(display["bar"]).toMatchObject({
			properties: {
				against: {
					type: "string",
					description:
						"The query entry each bar is read against (a goal, the average of all): drawn as a tick on the bar, not as a bar of its own.",
				},
			},
		});
		expect(display["area"]).toMatchObject({ properties: { share: { type: "boolean" } } });
		expect(display["multiples"]).toMatchObject({
			properties: { ownScales: { type: "boolean" } },
		});
		expect(display["line"]).toEqual({
			type: "object",
			additionalProperties: true,
			properties: {
				keepDateRange: {
					type: "boolean",
					description: "Keep the widget's own date range over the viewer's and the dashboard's.",
				},
				keepFilters: {
					type: "boolean",
					description: "Keep the widget's own filters: the viewer's filter picks do not narrow it.",
				},
				empty: {
					type: "string",
					description: "What the tile says when its answer has no rows.",
				},
				calendarTimezone: { type: "string", description: DISPLAY_HELP["calendarTimezone"] },
				compareQueries: {
					type: "array",
					items: { type: "string" },
					description: DISPLAY_HELP["compareQueries"],
				},
				colors: {
					type: "object",
					additionalProperties: { type: "string" },
					description: "A colour per series, by the series' label: any CSS colour.",
				},
				around: { type: "string", description: DISPLAY_HELP["around"] },
				between: {
					type: "array",
					items: { type: "string" },
					description: DISPLAY_HELP["between"],
				},
				fromZero: { type: "boolean", description: DISPLAY_HELP["fromZero"] },
				joinGaps: { type: "boolean", description: DISPLAY_HELP["joinGaps"] },
			},
		});
		expect(display["number"]).toMatchObject({
			properties: { changePlaces: { type: "integer", minimum: 0, maximum: 6 } },
		});
		expect(display["bar"]).toMatchObject({
			properties: {
				goal: { type: "boolean" },
				around: { type: "string" },
				namesInside: { type: "boolean" },
				shade: { type: "boolean" },
				striped: { type: "boolean" },
				valueLabels: { type: "boolean" },
			},
		});
		expect(display["multiples"]).toMatchObject({ properties: { columns: { type: "boolean" } } });
	});
});

describe("a list's link, which an editor writes", () => {
	const hostile = [
		"javascript:alert(document.cookie)",
		"JavaScript:alert(1)",
		"data:text/html,<script>alert(1)</script>",
		"//evil.example/{id}",
		"/\\evil.example/{id}",
		"/\t/evil.example/{id}",
		"https://evil.example/{id}",
		" /tasks/{id}",
		"tasks/{id}",
	];

	it.each(hostile)(
		"refuses %j when a document is checked, and never reads it when stored",
		(href) => {
			expect(displayIssues("list", { href }, ["display"])).toEqual([
				expect.objectContaining({ code: "DISPLAY_INVALID", path: ["display", "href"] }),
			]);
			expect(displayOf("list", { href }).href).toBeUndefined();
		},
	);

	it("takes a path on this site", () => {
		expect(displayIssues("list", { href: "/tasks/{id}" })).toEqual([]);
		expect(displayOf("list", { href: "/tasks/{id}" }).href).toBe("/tasks/{id}");
	});
});
