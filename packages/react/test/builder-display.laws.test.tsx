import {
	type Doc,
	defineModel,
	documentDisplayIssues,
	editedDisplayIssues,
	emptyDoc,
	type StoredQuery,
	type Widget,
} from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { type Display, pruned } from "../src/builder/display";

// Law: the builder never offers to save a display core refuses. For every query before and
// after an edit in a small world, every kind before and after, and every display core accepts
// before, the display the builder keeps after the edit (`pruned`) passes core's check of an
// edit (`editedDisplayIssues`) with the model. The world is the task tracker of `fixtures.ts`,
// with a model that lets a drill read its groups, and an invoice source to switch to.

const money = { scale: 2, stored: "decimal" } as const;

const model = defineModel({
	version: 1,
	sources: {
		task: {
			in: "db",
			table: "task",
			key: ["id"],
			measures: {
				count: { kind: "count", merge: "sum" },
				hours: { kind: "sum", of: "hours", numeric: money, merge: "sum" },
			},
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				owner: { kind: "string", column: "owner", collation: "binary" },
				priority: { kind: "string", column: "priority", collation: "binary" },
			},
			drill: { prefer: ["status", "owner", "priority"] },
		},
		invoice: {
			in: "db",
			table: "invoice",
			key: ["id"],
			measures: { revenue: { kind: "sum", of: "revenue", numeric: money, merge: "sum" } },
			dimensions: { plan: { kind: "string", column: "plan", collation: "binary" } },
			drill: { prefer: ["plan"] },
		},
	},
});

const COUNT = { id: "count", measure: "task.count" };
const HOURS = { id: "hours", measure: "task.hours" };
const SHARE: NonNullable<StoredQuery["calc"]>[number] = {
	id: "share",
	formula: { op: "/", args: [{ ref: "count" }, { ref: "hours" }] },
};
const group = (name: string) => ({ id: name, member: `task.${name}` });

const task = (parts: Partial<StoredQuery>): StoredQuery => ({
	kind: "aggregate",
	source: "task",
	measures: [COUNT, HOURS],
	dimensions: [group("status")],
	calc: [SHARE],
	...parts,
});

/** Queries one edit apart from the first, and from each other: a group, a value, the source. */
const QUERIES: readonly StoredQuery[] = [
	task({}),
	task({ measures: [COUNT], calc: [] }),
	task({ dimensions: [group("status"), group("owner")] }),
	task({ dimensions: [group("status"), group("priority")] }),
	task({ dimensions: [] }),
	task({ dimensions: [group("owner")], calc: [] }),
	{
		kind: "aggregate",
		source: "invoice",
		measures: [{ id: "revenue", measure: "invoice.revenue" }],
		dimensions: [{ id: "plan", member: "invoice.plan" }],
	},
];

const KINDS = ["table", "number", "bar", "list", "line"] as const;
const FIELDS = ["task.status", "task.owner", "task.priority"];
const ENTRIES = ["count", "hours", "share", "status", "owner", "m2"];

/** Every display to try: one of each option the builder edits, and comparisons by each field. */
const DISPLAYS: readonly Display[] = [
	{},
	...ENTRIES.flatMap((entry) => [
		{ value: entry },
		{ secondary: entry },
		{ against: entry },
		{ around: entry },
		{ between: [entry] },
		{ bars: [entry] },
		{ heat: [entry] },
		{ title: entry },
		{ subtitle: [entry] },
	]),
	{ bars: ["count", "hours", "share"], full: true },
	{ goal: true, namesInside: true, shade: true, striped: true, valueLabels: true },
	{ between: ["count", "hours"] },
	{ colors: { Tasks: "#7c3aed" } },
	...FIELDS.map((field) => ({ comparisons: { Done: [field] } })),
	...FIELDS.flatMap((first) =>
		FIELDS.filter((field) => field !== first).map((second) => ({
			comparisons: { Done: [first, second], Open: [first] },
		})),
	),
];

const docOf = (kind: string, query: StoredQuery, display: Display): Doc => {
	const widget: Widget = { kind, title: "Tasks", queries: { main: query }, display };
	return { ...emptyDoc("Tasks"), widgets: { w: widget } };
};

type Case = { kind: string; before: StoredQuery; display: Display };

/** Each kind, query and display core accepts as a dashboard's own. */
const ACCEPTED: readonly Case[] = KINDS.flatMap((kind) =>
	QUERIES.flatMap((before) =>
		DISPLAYS.filter(
			(display) => documentDisplayIssues(docOf(kind, before, display), model).length === 0,
		).map((display) => ({ kind, before, display })),
	),
);

/** Each edit of an accepted case after which core refuses what the builder kept, with why. */
function refusedAfterEdits() {
	return ACCEPTED.flatMap(({ kind, before, display }) =>
		KINDS.flatMap((next) =>
			QUERIES.flatMap((after) => {
				const kept = pruned(display, { kind: next, before, after });
				const saved = docOf(next, after, kept);
				// As an edit, and as a dashboard's own: the widget copied as JSON into code starts.
				const issues = [
					...editedDisplayIssues(docOf(kind, before, display), saved, model),
					...documentDisplayIssues(saved, model),
				];
				return issues.length === 0 ? [] : [{ kind, next, display, kept, after, issues }];
			}),
		),
	);
}

describe("the builder's pruning and core's check of a display", () => {
	it("tries displays of every kind, comparisons among them", () => {
		expect(ACCEPTED.some((c) => c.display["comparisons"] !== undefined)).toBe(true);
		expect(new Set(ACCEPTED.map((c) => c.kind))).toEqual(new Set(KINDS));
	});

	it("keeps no display core would refuse after the query or the kind changed", () => {
		expect(refusedAfterEdits().slice(0, 3)).toEqual([]);
	});
});
