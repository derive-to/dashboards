import { describe, expect, it } from "vitest";
import { composeTile, type Doc, type StoredQuery } from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

const jobs: StoredQuery = {
	kind: "aggregate",
	source: "job",
	measures: [{ id: "n", measure: "job.count" }],
	time: {
		dimension: "job.createdAt",
		grain: "day",
		range: { last: 7, unit: "day", includeCurrent: true },
	},
};
const artifacts: StoredQuery = {
	kind: "aggregate",
	source: "artifact",
	measures: [{ id: "n", measure: "artifact.count" }],
};

const doc = (more: Partial<Doc> = {}): Doc => ({
	specVersion: 1,
	meta: { title: "Jobs" },
	tabs: [{ id: "main", title: "Overview", layout: [] }],
	widgets: {
		jobs: { kind: "line", title: "Jobs", queries: { main: jobs } },
		kept: {
			kind: "line",
			title: "Kept",
			queries: { main: jobs },
			display: { keepDateRange: true },
		},
		artifacts: { kind: "number", title: "Artifacts", queries: { main: artifacts } },
	},
	controls: [
		{ id: "range", label: "Range", kind: "date_range", presets: [] },
		{
			id: "status",
			label: "Status",
			kind: "filter",
			member: "job.status",
			ops: ["equals", "in", "set", "notSet"],
			values: ["done", "failed"],
			multi: false,
		},
	],
	scope: { bySource: {} },
	...more,
});

const LAST_30 = { last: 30, unit: "day", includeCurrent: true } as const;
const SCOPE_90 = { last: 90, unit: "day", includeCurrent: true } as const;
const compose = (widgetId: string, d: Doc, picks = {}) =>
	composeTile({ model: deriveModel, doc: d, widgetId, picks });

describe("composeTile", () => {
	it("keeps the query's range when nothing else sets one", () => {
		expect(compose("jobs", doc()).query.time?.range).toEqual(jobs.time?.range);
	});

	it("takes the viewer's pick over the dashboard's range, and the dashboard's over the query's", () => {
		const scoped = doc({ scope: { bySource: {}, dateRange: SCOPE_90 } });
		expect(compose("jobs", scoped).query.time?.range).toEqual(SCOPE_90);
		expect(compose("jobs", scoped, { range: LAST_30 }).query.time?.range).toEqual(LAST_30);
	});

	it("lets a widget keep its own range over every other", () => {
		const scoped = doc({ scope: { bySource: {}, dateRange: SCOPE_90 } });
		expect(compose("kept", scoped, { range: LAST_30 }).query.time?.range).toEqual(jobs.time?.range);
	});

	it("applies a filter pick to the tiles that can read it and reports it dropped on the rest", () => {
		const pick = { status: { op: "equals" as const, values: ["done"] } };
		expect(compose("jobs", doc(), pick)).toMatchObject({
			query: { filters: { member: "job.status", op: "equals", values: ["done"] } },
			coverage: { applied: ["status"], dropped: [] },
		});
		expect(compose("artifacts", doc(), pick).coverage).toEqual({
			applied: [],
			dropped: ["status"],
		});
	});

	it("applies a pick through the control's field on the tile's own source, where it names one there too", () => {
		// One control for a field that several sources each carry: a tile is narrowed through
		// the one of them its source can read, and the pick is dropped only where none can be.
		const both = doc({
			controls: [
				{
					id: "status",
					label: "Status",
					kind: "filter",
					member: "job.status",
					also: ["artifact.kind"],
					ops: ["equals", "in"],
					multi: false,
				},
			],
		});
		const pick = { status: { op: "equals" as const, values: ["done"] } };
		expect(compose("jobs", both, pick)).toMatchObject({
			query: { filters: { member: "job.status", op: "equals", values: ["done"] } },
			coverage: { applied: ["status"], dropped: [] },
		});
		expect(compose("artifacts", both, pick)).toMatchObject({
			query: { filters: { member: "artifact.kind", op: "equals", values: ["done"] } },
			coverage: { applied: ["status"], dropped: [] },
		});
	});

	it("takes an empty pick for set and notSet: the leaf tests null itself", () => {
		const pick = { status: { op: "notSet" as const, values: [] } };
		expect(compose("jobs", doc(), pick).query.filters).toEqual({
			member: "job.status",
			op: "notSet",
			values: [],
		});
	});

	it.each([
		["an unknown control", { nope: { op: "equals", values: ["done"] } }],
		["a value on notSet", { status: { op: "notSet", values: ["done"] } }],
		["no value on equals", { status: { op: "equals", values: [] } }],
		["an operator the control does not allow", { status: { op: "contains", values: ["d"] } }],
		["a value outside the control's list", { status: { op: "equals", values: ["lost"] } }],
		["two values on a single-value control", { status: { op: "in", values: ["done", "failed"] } }],
		["a date range on a filter control", { status: LAST_30 }],
	])("refuses %s", (_name, picks) => {
		expect(() => compose("jobs", doc(), picks)).toThrow(
			expect.objectContaining({ code: "PICK_INVALID" }),
		);
	});

	it("ANDs a filter for each source into the tiles of the sources it names", () => {
		const d = doc({
			controls: [...doc().controls, { id: "where", label: "Filters", kind: "filters" }],
		});
		const where = {
			bySource: {
				job: {
					any: [
						{ member: "job.status", op: "equals", values: ["done"] },
						{ member: "job.kind", op: "equals", values: ["run"] },
					],
				},
			},
		} as const;
		const tile = compose("jobs", d, { where, status: { op: "equals", values: ["done"] } });
		// In the order the picks are written.
		expect(tile.picked).toEqual([
			where.bySource.job,
			{ member: "job.status", op: "equals", values: ["done"] },
		]);
		expect(tile.query.filters).toEqual({ all: tile.picked });
		expect(tile.unpicked.filters).toBeUndefined();
		expect(tile.coverage).toEqual({ applied: ["where", "status"], dropped: [] });
		const other = compose("artifacts", d, { where });
		expect(other.query.filters).toBeUndefined();
		expect(other.coverage.dropped).toEqual(["where"]);
	});

	it("refuses a filter for a source that names a member the source cannot read", () => {
		const d = doc({ controls: [{ id: "where", label: "Filters", kind: "filters" }] });
		const where = { bySource: { job: { member: "job.nothing", op: "equals", values: ["x"] } } };
		expect(() => compose("jobs", d, { where })).toThrow(/cannot read/u);
		expect(() => compose("jobs", d, { where: { op: "equals", values: ["x"] } })).toThrow(
			/filter for each source/u,
		);
	});

	it("lets a widget keep its own filters: no filter pick narrows it", () => {
		const d = doc({
			controls: [...doc().controls, { id: "where", label: "Filters", kind: "filters" }],
			widgets: {
				...doc().widgets,
				own: {
					kind: "line",
					title: "Own",
					queries: { main: jobs },
					display: { keepFilters: true },
				},
			},
		});
		const where = { bySource: { job: { member: "job.kind", op: "equals", values: ["run"] } } };
		const tile = compose("own", d, {
			where,
			status: { op: "equals", values: ["done"] },
			range: LAST_30,
		});
		expect(tile.query.filters).toBeUndefined();
		expect(tile.query.time?.range).toEqual(LAST_30);
		expect(tile.coverage.dropped.toSorted()).toEqual(["status", "where"]);
	});

	it("ANDs the dashboard's filter for the tile's source, and refuses one the source cannot read", () => {
		const status = { id: "f", member: "job.status", op: "equals" as const, values: ["done"] };
		expect(compose("jobs", doc({ scope: { bySource: { job: status } } })).query.filters).toEqual({
			member: "job.status",
			op: "equals",
			values: ["done"],
		});
		const wrong = { id: "f", member: "job.nope", op: "equals" as const, values: ["x"] };
		expect(() => compose("jobs", doc({ scope: { bySource: { job: wrong } } }))).toThrow(
			expect.objectContaining({ code: "SCOPE_UNFIT" }),
		);
	});

	it("returns the lock apart from the query, without ids", () => {
		const lock = [
			{
				id: "l1",
				on: "agent",
				filter: { id: "x", member: "agent.name", op: "equals" as const, values: ["w"] },
			},
		];
		const tile = compose("jobs", doc({ scope: { bySource: {}, lock } }));
		expect(tile.lock).toEqual([
			{ on: "agent", filter: { member: "agent.name", op: "equals", values: ["w"] } },
		]);
		expect(tile.query.filters).toBeUndefined();
	});

	it("refuses a widget or query the dashboard does not have", () => {
		expect(() => compose("ghost", doc())).toThrow(
			expect.objectContaining({ code: "TILE_UNKNOWN" }),
		);
	});
});

it("refuses inherited query names unless the widget saved one", () => {
	const ask = (d: Doc) =>
		composeTile({ model: deriveModel, doc: d, widgetId: "jobs", queryName: "toString", picks: {} });
	expect(() => ask(doc())).toThrow(expect.objectContaining({ code: "TILE_UNKNOWN" }));
	expect(() =>
		ask(
			doc({
				widgets: {
					jobs: { kind: "table", title: "Jobs", queries: { main: jobs, ["toString"]: jobs } },
				},
			}),
		),
	).not.toThrow();
});
