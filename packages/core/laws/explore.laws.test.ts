import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { OWNER } from "../conformance/helpers";
import {
	adopted,
	carriedApart,
	composeTile,
	type Doc,
	encodeExplore,
	exploreFrom,
	resolveDimension,
	type StoredFilter,
	type StoredQuery,
	savedQuery,
	toWire,
} from "../src/index";
import { evaluate } from "../src/oracle/index";
import { decodeExplore } from "../src/schema/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar } from "./engine-queries";

/**
 * Explore from a tile shows the same numbers the tile showed. For generated dashboards (a
 * filter of the dashboard's own, a date range, a lock on the tile's source or another) read by an owner who may read every row, tiles
 * (their own filter, dates, whether they keep them) and picks (a filter on the tile's field,
 * one reached through a join, one on another source's field, a date range), whenever
 * `exploreFrom` leaves nothing out, the oracle's rows for the free query it makes, run with no
 * lock, are the rows of the tile, composed by the server's rule and run under its lock. And it
 * leaves out exactly what it cannot carry: a pick no field of the tile's source takes, a lock on
 * another source, and the dashboard's own time zone (the tile is read in it, the free query in
 * the host's). Every query of the widget is carried so, not its main one alone. Written back
 * over the tile untouched, each is the tile's own query again: what came from the dashboard is
 * not written into it. And where the person matches any of the filter's parts, the dashboard's
 * parts still narrow it: saved, the tile reads under the same picks what Explore showed, and
 * nothing of the dashboard's is written into it.
 */

const NOW = new Date(Date.UTC(2026, 10, 11));
const STATUSES = ["done", "failed", "run"] as const;
const reads = (source: string, member: string) =>
	resolveDimension(deriveModel, source, member) !== undefined;

/** Each field a generated condition is on, with values its rows hold. */
const VALUES = {
	"job.status": ["done", "failed"],
	"job.kind": ["run", "ask"],
	"job.agent.name": ["Builder", "Derive"],
} as const;

const leaf = (id: string) =>
	fc
		.record({
			member: fc.constantFrom(...(Object.keys(VALUES) as (keyof typeof VALUES)[])),
			op: fc.constantFrom("equals" as const, "notEquals" as const),
			at: fc.integer({ min: 0, max: 1 }),
		})
		.map(({ member, op, at }) => ({ id, member, op, values: [VALUES[member][at] ?? ""] }));

/**
 * A tile's own filter: one condition, or a top matching all or any of two. One has a part whose
 * id a host wrote to start as a carried part's does (`from:`): it is the tile's own all the same.
 */
const ownFilter: fc.Arbitrary<StoredFilter | undefined> = fc.option(
	fc.oneof(
		leaf("f1"),
		fc.record({ id: fc.constant("filters"), all: fc.tuple(leaf("f1"), leaf("f2")) }),
		fc.record({ id: fc.constant("filters"), all: fc.tuple(leaf("f1"), leaf("from:mine")) }),
		fc.record({ id: fc.constant("filters"), any: fc.tuple(leaf("f1"), leaf("f2")) }),
	),
	{ nil: undefined },
);

/** Ranges that hold every row, the first day's, and the second and third days'. */
const RANGES = [
	{ last: 1, unit: "month" as const, includeCurrent: true },
	{ from: "2026-11-01T00:00:00Z", to: "2026-11-02T00:00:00Z" },
	{ from: "2026-11-02T00:00:00Z", to: "2026-11-04T00:00:00Z" },
];
const range = fc.constantFrom(...RANGES);

const tile = fc.record({
	measures: fc.subarray(["job.count", "job.spend"], { minLength: 1 }),
	dims: fc.subarray(["job.status", "job.kind", "job.agent.name"], { maxLength: 2 }),
	filters: ownFilter,
	time: fc.option(
		fc.record({ grain: fc.option(fc.constantFrom("day" as const, "week" as const)), range }),
		{ nil: undefined },
	),
	keeps: fc.boolean(),
});

const dashboard = fc.record({
	scope: fc.option(leaf("s1"), { nil: undefined }),
	dateRange: fc.option(range, { nil: undefined }),
	lock: fc.constantFrom(undefined, "job" as const, "agent" as const),
	/** A time zone of the dashboard's own, which its tiles read in whatever the host's is. */
	zone: fc.constantFrom(undefined, "Pacific/Auckland" as const),
	/** A second query on the widget, as a host's own kind may have. */
	second: fc.boolean(),
});

const picks = fc.record(
	{
		status: fc.record({
			op: fc.constantFrom("in" as const, "notIn" as const),
			values: fc.subarray([...STATUSES], { minLength: 1 }),
		}),
		agent: fc.record({
			op: fc.constantFrom("in" as const, "notIn" as const),
			values: fc.subarray(["Builder", "Derive"], { minLength: 1 }),
		}),
		artifact: fc.record({ op: fc.constant("in" as const), values: fc.constant(["note"]) }),
		dates: range,
		// A second date control: where both are picked, the tile reads the later pick's.
		until: range,
	},
	{ requiredKeys: [] },
);

type Tile = typeof tile extends fc.Arbitrary<infer T> ? T : never;
type Dash = typeof dashboard extends fc.Arbitrary<infer T> ? T : never;

function queryOf(t: Tile): StoredQuery {
	return {
		kind: "aggregate",
		source: "job",
		measures: t.measures.map((measure, i) => ({ id: `m${String(i + 1)}`, measure })),
		dimensions: t.dims.map((member, i) => ({ id: `d${String(i + 1)}`, member })),
		...(t.filters === undefined ? {} : { filters: t.filters }),
		...(t.time === undefined
			? {}
			: {
					time: {
						dimension: "job.createdAt",
						range: t.time.range,
						...(t.time.grain === null ? {} : { grain: t.time.grain }),
					},
				}),
	};
}

const LOCKS = {
	job: {
		id: "l1",
		on: "job",
		filter: { id: "x", member: "job.status", op: "notEquals", values: ["failed"] },
	},
	agent: {
		id: "l1",
		on: "agent",
		filter: { id: "x", member: "agent.name", op: "equals", values: ["Derive"] },
	},
} as const;

function docOf(t: Tile, d: Dash): Doc {
	return {
		specVersion: 1,
		meta: { title: "Jobs" },
		tabs: [{ id: "main", title: "Overview", layout: [] }],
		widgets: {
			jobs: {
				kind: "bar",
				title: "Jobs",
				queries: { main: queryOf(t), ...(d.second ? { beside: queryOf(t) } : {}) },
				...(t.keeps ? { display: { keepDateRange: true } } : {}),
			},
		},
		controls: [
			{
				id: "status",
				label: "Status",
				kind: "filter",
				member: "job.status",
				ops: ["in", "notIn"],
				values: [...STATUSES],
				multi: true,
			},
			{
				id: "agent",
				label: "Agent",
				kind: "filter",
				member: "agent.name",
				also: ["job.agent.name"],
				ops: ["in", "notIn"],
				values: "lookup",
				multi: true,
			},
			{
				id: "artifact",
				label: "Artifact kind",
				kind: "filter",
				member: "artifact.kind",
				ops: ["in"],
				values: "lookup",
				multi: true,
			},
			{ id: "dates", label: "Dates", kind: "date_range", presets: [] },
			{ id: "until", label: "Until", kind: "date_range", presets: [] },
		],
		scope: {
			bySource: d.scope === undefined ? {} : { job: d.scope },
			...(d.dateRange === undefined ? {} : { dateRange: d.dateRange }),
			...(d.lock === undefined ? {} : { lock: [LOCKS[d.lock]] }),
			...(d.zone === undefined ? {} : { timezone: d.zone }),
		},
	};
}

const run = (
	query: ReturnType<typeof toWire>["wire"],
	locks: ReturnType<typeof composeTile>["lock"],
	c: Parameters<typeof evaluate>[0]["calendar"],
) =>
	evaluate({
		model: deriveModel,
		data: DERIVE_ROWS,
		query,
		principal: OWNER,
		// The generated locks name no viewer value: each entry is already bound.
		locks: locks.flatMap((l) =>
			"values" in l.filter ? [{ on: l.on, filter: { ...l.filter, values: l.filter.values } }] : [],
		),
		now: NOW,
		calendar: c,
	}).rows;

/** The builder's Match any, pressed: the top's parts under a top that matches any of them. */
function matchedAny(filter: StoredFilter): StoredFilter {
	if ("all" in filter) return { id: "filters", any: filter.all };
	return "any" in filter ? { ...filter, id: "filters" } : { id: "filters", any: [filter] };
}

describe("explore from a tile", () => {
	it("reads the rows the tile reads whenever it leaves nothing out", () => {
		let compared = 0;
		fc.assert(
			fc.property(tile, dashboard, picks, calendar, (t, d, picked, c) => {
				const doc = docOf(t, d);
				const view = { picks: picked };
				const explored = exploreFrom(doc, "jobs", view, reads);
				if (explored.left.length > 0) return;
				const asked = { model: deriveModel, doc, widgetId: "jobs", picks: view.picks };
				const composed = composeTile(asked);
				const main = explored.widget.queries["main"];
				if (main === undefined) throw new Error("The explored widget has no main query.");
				const rows = run(toWire(main).wire, [], c);
				if (rows.length > 0) compared += 1;
				// A tile is read in its dashboard's zone where it has one; a free query in the host's.
				const tileCalendar = { ...c, timezone: doc.scope.timezone ?? c.timezone };
				expect(rows).toEqual(run(composed.query, composed.lock, tileCalendar));
				// Each query of the widget reads what the tile's reads: none is left as stored.
				for (const [name, stored] of Object.entries(explored.widget.queries)) {
					const beside = composeTile({ ...asked, queryName: name });
					expect(run(toWire(stored).wire, [], c)).toEqual(run(beside.query, beside.lock, c));
				}
			}),
			{ numRuns: 1500 },
		);
		// Not vacuous: some cases leave nothing out and read rows. About 25 of the 1500 do, and
		// by chance as few as 12 (of 24 seeds tried), so the least asked for is well under that:
		// a count near the average fails a fresh seed now and then, with nothing wrong.
		expect(compared).toBeGreaterThan(5);
	});

	it("leaves out exactly a pick on another source's field, a lock on another source and the dashboard's own zone", () => {
		fc.assert(
			fc.property(tile, dashboard, picks, (t, d, picked) => {
				const { left } = exploreFrom(docOf(t, d), "jobs", { picks: picked }, reads);
				const expected = [
					...("artifact" in picked
						? [{ kind: "pick", id: "artifact", label: "Artifact kind" }]
						: []),
					...(d.lock === "agent" ? [{ kind: "lock", id: "l1", on: "agent", label: "agent" }] : []),
					...(d.zone === undefined ? [] : [{ kind: "zone", zone: d.zone }]),
				];
				expect(left).toEqual(expected);
			}),
			{ numRuns: 200 },
		);
	});

	it("writes back the tile's own query exactly when nothing was changed", () => {
		fc.assert(
			fc.property(tile, dashboard, picks, (t, d, picked) => {
				const doc = docOf(t, d);
				const { queries } = exploreFrom(doc, "jobs", { picks: picked }, reads).widget;
				expect(Object.keys(queries)).toEqual(d.second ? ["main", "beside"] : ["main"]);
				for (const query of Object.values(queries))
					expect(savedQuery(query, queryOf(t), query.time?.range)).toEqual(queryOf(t));
			}),
			{ numRuns: 300 },
		);
	});

	it("keeps the dashboard's parts narrowing when the person matches any of the parts, so the tile saved reads what Explore showed", () => {
		let compared = 0;
		fc.assert(
			fc.property(tile, dashboard, picks, calendar, (t, d, picked, c) => {
				const doc = docOf(t, d);
				const explored = exploreFrom(doc, "jobs", { picks: picked }, reads);
				const main = explored.widget.queries["main"];
				if (main?.filters === undefined) return;
				const any = { ...main, filters: carriedApart(matchedAny(main.filters)) };
				const saved = savedQuery(any, queryOf(t), any.time?.range);
				// Nothing of the dashboard's is written into the tile: only an id the tile had.
				expect(JSON.stringify(saved.filters ?? null)).not.toMatch(/"from:(?!mine")/u);
				if (explored.left.length > 0) return;
				const jobs = { ...explored.widget, queries: { main: saved } };
				const after: Doc = { ...doc, widgets: { jobs } };
				const composed = composeTile({
					model: deriveModel,
					doc: after,
					widgetId: "jobs",
					picks: picked,
				});
				const rows = run(toWire(any).wire, [], c);
				if (rows.length > 0) compared += 1;
				expect(rows).toEqual(run(composed.query, composed.lock, c));
			}),
			{ numRuns: 3000 },
		);
		expect(compared).toBeGreaterThan(15);
	});

	it("adds to a dashboard as a widget whose carried filters are its own, read as they were", () => {
		fc.assert(
			fc.property(tile, dashboard, picks, (t, d, picked) => {
				const { widget } = exploreFrom(docOf(t, d), "jobs", { picks: picked }, reads);
				const own = adopted(widget);
				const query = own.queries["main"];
				const before = widget.queries["main"];
				if (query === undefined || before === undefined) throw new Error("No main query.");
				// Saved back over a tile with no filter, every part is kept: none is the dashboard's now.
				const { filters: _none, ...bare } = query;
				expect(savedQuery(query, bare).filters).toEqual(query.filters);
				expect(toWire(query).wire).toEqual(toWire(before).wire);
			}),
			{ numRuns: 100 },
		);
	});

	it("makes a widget the server would add, which a link carries whole", () => {
		fc.assert(
			fc.property(tile, dashboard, picks, (t, d, picked) => {
				const { widget } = exploreFrom(docOf(t, d), "jobs", { picks: picked }, reads);
				expect(decodeExplore(encodeExplore(widget))).toEqual(widget);
			}),
			{ numRuns: 100 },
		);
	});
});
