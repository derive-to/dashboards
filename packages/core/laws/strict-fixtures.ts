/**
 * Inputs with every kind of object each schema of input has, at every depth: a document, one
 * command of each kind, a free query, an agent's question, picks and a drill. The strictness
 * law puts an unknown key into each of their objects in turn.
 */

const filterOfEveryKind = {
	id: "f0",
	all: [
		{ id: "f1", member: "job.status", op: "equals", values: ["done"] },
		{ id: "f2", member: "job.owner", op: "equals", viewer: "id" },
		{ id: "f3", member: "job.status", op: "equals", variable: "status" },
		{ id: "f4", not: { id: "f5", member: "job.status", op: "notSet", values: [] } },
		{ id: "f6", any: [{ id: "f7", member: "job.status", op: "in", values: ["a", "b"] }] },
		{
			id: "f8",
			some: { join: "team", where: { id: "f9", member: "team.name", op: "equals", values: ["x"] } },
		},
		{
			id: "f10",
			none: {
				join: "team",
				where: { id: "f11", member: "team.name", op: "equals", values: ["y"] },
			},
		},
	],
};

const storedQuery = {
	kind: "aggregate",
	source: "job",
	measures: [{ id: "n", measure: "job.count", filter: filterOfEveryKind, label: "Jobs" }],
	dimensions: [
		{ id: "s", member: "job.status", limit: 5, other: true, rankBy: { by: "n", dir: "desc" } },
	],
	time: {
		dimension: "job.createdAt",
		grain: "day",
		range: { last: 7, unit: "day", includeCurrent: true },
		compare: "previous_period",
	},
	filters: { id: "g", member: "job.status", op: "notEquals", values: ["x"] },
	calc: [
		{
			id: "share",
			formula: { op: "/", args: [{ ref: "n" }, { op: "abs", args: [{ ref: "n", of: "total" }] }] },
			format: "percent",
			label: "Share",
		},
		{ id: "two", formula: { op: "*", args: [{ lit: 2 }, { ref: "n" }] } },
	],
	order: [{ id: "o1", by: "n", dir: "desc" }],
	limit: 10,
	total: true,
	fill: "zero",
};

const widget = {
	kind: "bar",
	title: "Jobs",
	queries: { main: storedQuery },
	display: { keepDateRange: true },
};

const controls = [
	{
		id: "status",
		label: "Status",
		kind: "filter",
		member: "job.status",
		ops: ["in"],
		values: ["a"],
		multi: true,
	},
	{
		id: "when",
		label: "When",
		kind: "date_range",
		min: { from: "2026-01-01", to: "2026-02-01" },
		max: { last: 30, unit: "day", includeCurrent: false },
		presets: [{ last: 7, unit: "day", includeCurrent: true }],
	},
	{ id: "v", label: "Var", kind: "variable", variable: "status" },
];

const lockEntry = {
	id: "L",
	on: "job",
	through: "team",
	filter: { id: "lf", member: "team.name", op: "equals", values: ["Support"] },
};

/** A document with every kind of object a document has. */
export const fullDocument = {
	specVersion: 1,
	meta: { title: "Jobs", description: "All of them" },
	tabs: [{ id: "main", title: "Overview", layout: [{ widget: "w", x: 0, y: 0, w: 6, h: 4 }] }],
	widgets: { w: widget },
	controls,
	scope: {
		bySource: { job: filterOfEveryKind },
		dateRange: { from: "2026-01-01", to: "2026-03-01" },
		timezone: "Europe/Paris",
		lock: [lockEntry],
	},
	ext: { plugin: { v: 1 } },
};

const at = { x: 0, y: 0, w: 4, h: 2 };

/** One command of each kind, every optional part given. */
export const everyCommand = [
	{ commandId: "c1", type: "meta.set", title: "T", description: "D" },
	{ commandId: "c2", type: "widget.add", tab: "main", id: "w2", widget, at },
	{ commandId: "c3", type: "widget.remove", id: "w" },
	{ commandId: "c4", type: "widget.setQuery", id: "w", name: "main", query: storedQuery },
	{ commandId: "c5", type: "widget.update", id: "w", title: "T", kind: "line", display: {} },
	{ commandId: "c6", type: "widget.move", id: "w", tab: "main", at },
	{ commandId: "c7", type: "tab.add", id: "t2", title: "Two", at: 1 },
	{ commandId: "c8", type: "tab.update", id: "main", title: "One" },
	{ commandId: "c9", type: "tab.move", id: "main", to: 0 },
	{ commandId: "c10", type: "tab.remove", id: "t2" },
	{ commandId: "c11", type: "control.add", control: controls[1] },
	{ commandId: "c12", type: "control.remove", id: "status" },
	{ commandId: "c13", type: "lock.set", entry: lockEntry },
	{ commandId: "c14", type: "lock.remove", id: "L" },
];

/** A free query with every kind of object a query has. */
export const fullQuery = {
	kind: "aggregate",
	source: "job",
	measures: [
		{
			id: "m1",
			measure: "job.count",
			label: "Jobs",
			filter: {
				all: [
					{ member: "job.status", op: "equals", values: ["done"] },
					{ member: "job.owner", op: "equals", viewer: "id" },
					{ member: "job.status", op: "equals", variable: "status" },
					{ not: { member: "job.status", op: "notSet", values: [] } },
					{ any: [{ member: "job.status", op: "in", values: ["a"] }] },
					{ some: { join: "team", where: { member: "team.name", op: "equals", values: ["x"] } } },
					{ none: { join: "team", where: { member: "team.name", op: "equals", values: ["y"] } } },
				],
			},
		},
	],
	dimensions: [
		{ id: "d1", member: "job.status", limit: 5, other: true, rankBy: { by: "m1", dir: "desc" } },
	],
	time: {
		dimension: "job.createdAt",
		grain: "day",
		range: { from: "2026-01-01", to: "2026-02-01" },
		compare: "previous_year",
	},
	calc: [
		{ id: "c1", formula: { op: "/", args: [{ ref: "m1" }, { op: "abs", args: [{ lit: 2 }] }] } },
	],
	order: [{ by: "c1", dir: "asc" }],
	limit: 10,
};

/** Picks of every shape. */
export const fullPicks = {
	status: { op: "in", values: ["a"] },
	when: { last: 7, unit: "day", includeCurrent: true },
	span: { from: "2026-01-01", to: "2026-02-01" },
	flag: true,
};

/** A drill from a dashboard tile, every optional part given. */
export const fullDrill = {
	origin: {
		kind: "dashboard",
		dashboardId: "d",
		widgetId: "w",
		query: "main",
		picks: fullPicks,
		document: { version: 3 },
	},
	entry: "m1",
	execution: "sealed",
	path: ["sealed"],
	view: { by: "breakdown", member: "job.status", search: "x" },
	views: [{ by: "items", fields: true }],
};
