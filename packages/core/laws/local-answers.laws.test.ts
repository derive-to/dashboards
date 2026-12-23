import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { rounded } from "../src/conformance/check";
import { tablesOf } from "../src/conformance/dataset";
import { memorySource } from "../src/conformance/memory/source";
import type { Doc } from "../src/document/types";
import { customReader, readQuery } from "../src/engine/index";
import { defineModel, type SourceFilters, type WireQuery } from "../src/index";
import { localModel } from "../src/local/model";
import { planLocal, tileForSlice } from "../src/local/plan";
import {
	answerLocally,
	localFit,
	type Slice,
	sliceQuery,
	sliceRows,
	type Unfit,
} from "../src/local/slice";
import type { DataRow } from "../src/oracle/index";
import { evaluate } from "../src/oracle/index";
import type { LockEntry } from "../src/query/compose";
import { composeTile } from "../src/query/compose-tile";
import type { BoundFilter, WireFilter } from "../src/query/filter";
import { formatTextTime } from "../src/time/instant";
import { momentMicros, Temporal } from "../src/time/temporal";

// The local answer of a tile, read from a slice the server read once, is the oracle's answer of
// the tile with the picks ANDed in: for generated queries, picks, viewers, locks and calendars.

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		t: {
			table: "t",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: {
				count: { kind: "count", merge: "sum" },
				handled: {
					kind: "count",
					merge: "sum",
					where: { member: "t.status", op: "equals", values: ["done"] },
				},
				cost: { kind: "sum", of: "cost", numeric: { scale: 2, stored: "decimal" }, merge: "sum" },
				wait: { kind: "sum", of: "wait", numeric: "float", merge: "sum", format: "duration" },
				longest: { kind: "max", of: "wait", numeric: "float", merge: "max" },
				first: { kind: "min", of: "wait", numeric: "float", merge: "min" },
				share: { kind: "ratio", numerator: "handled", denominator: "count", merge: "none" },
				waitP50: { kind: "percentile", of: "wait", p: 50, merge: "none" },
				avgWait: { kind: "avg", of: "wait", numeric: "float", merge: "none" },
				people: { kind: "count", distinct: "person", merge: "none" },
			},
			dimensions: {
				channel: { kind: "string", column: "channel", collation: "ci" },
				team: { kind: "string", column: "team", collation: "binary" },
				// The team column again, marked as a field whose groups do not add up: a filter on it
				// is read into the slice by the server, never in the browser.
				squad: { kind: "string", column: "team", collation: "binary", total: false },
				status: { kind: "string", column: "status", collation: "binary" },
				priority: { kind: "number", column: "priority" },
				vip: { kind: "boolean", column: "vip" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
	},
});

const NOW = Temporal.Instant.from("2026-11-11T15:30:00Z");
/** Where a range that includes the current unit ends: with the minute being read. */
const ENDS = NOW.add({ minutes: 1 });
const DAY = 86_400_000;

/** Rows over the 70 days before now, in two orgs: a mulberry32 stream, so every run is the same. */
function rowsOf(count: number): DataRow[] {
	let seed = 7;
	const next = () => {
		seed = Math.imul(seed + 0x6d2b79f5, 1);
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T;
	const end = NOW.epochMilliseconds;
	return Array.from({ length: count }, (_, i) => ({
		id: `r${i}`,
		org_id: next() < 0.85 ? "o1" : "o2",
		// Two spellings of one value: a case-insensitive field is picked without case in the browser,
		// and a tile grouped by it is the server's (its label is the least spelling of the rows read).
		channel: pick(["Email", "email", "Chat", "Phone", null]),
		team: pick(["a", "b", "c"]),
		status: pick(["done", "open", "late"]),
		priority: pick([1, 2, 3]),
		vip: pick([true, false]),
		person: pick(["p1", "p2", "p3", "p4"]),
		cost: next() < 0.1 ? null : (Math.floor(next() * 100_000) / 100).toFixed(2),
		wait: next() < 0.1 ? null : Math.round(next() * 3600 * 100) / 100,
		created_at: new Date(end - Math.floor(next() * 70 * DAY)).toISOString(),
	}));
}

const DATA = { t: rowsOf(1500) };
const TABLES = tablesOf(model, DATA);
const CONTEXT = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };
const CALENDARS = [
	{ timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	{ timezone: "America/New_York", weekStart: 0, fiscalYearStartMonth: 4 },
] as const;
const VIEWERS = [
	{ channel: "user", viewer: { id: "u1", tenant: { org: "o1" } } },
	{ channel: "user", viewer: { id: "u2", tenant: { org: "o2" } } },
] as const;
const LOCKS: readonly (readonly LockEntry<BoundFilter>[])[] = [
	[],
	[{ on: "t", filter: { member: "t.team", op: "notEquals", values: ["c"] } }],
];
/** The fields the dashboard's filter controls narrow: every slice holds them. */
const CONTROLS = ["t.channel", "t.team", "t.vip"] as const;

const LOCAL_MEASURES = [
	"t.count",
	"t.handled",
	"t.cost",
	"t.wait",
	"t.longest",
	"t.first",
	"t.share",
];
const FIELDS = ["t.channel", "t.team", "t.priority", "t.vip"];

const EMAIL: WireFilter = { member: "t.channel", op: "equals", values: ["email"] };

const measuresArb = fc
	.subarray(LOCAL_MEASURES, { minLength: 1, maxLength: 3 })
	.chain((ms) =>
		fc.tuple(fc.constant(ms), fc.option(fc.constantFrom(...ms.keys()), { nil: undefined })),
	)
	.map(([ms, filtered]) =>
		ms.map((measure, i) => ({
			id: `m${i + 1}` as const,
			measure,
			...(i === filtered ? { filter: EMAIL } : {}),
		})),
	);

const rangeArb = fc.constantFrom(
	{ last: 7, unit: "day" as const, includeCurrent: true },
	{ last: 14, unit: "day" as const, includeCurrent: false },
	{ last: 2, unit: "week" as const, includeCurrent: false },
	{ last: 1, unit: "month" as const, includeCurrent: true },
	{ from: "2026-10-01T00:00:00Z", to: "2026-10-20T00:00:00Z" },
	{ from: "2026-10-01T06:00:00Z", to: "2026-10-20T00:00:00Z" },
);

const SHARE: NonNullable<WireQuery["calc"]>[number] = {
	id: "c1",
	formula: { op: "/", args: [{ ref: "m1" }, { ref: "m1", of: "total" }] },
};

/** The parts of a generated query besides its members and time: filters, totals, fill, a calc, a top. */
const shapeOf = (g: {
	base: boolean;
	total: boolean;
	fill: boolean;
	grain: string | undefined;
	share: boolean;
	top: string | undefined;
}): Partial<WireQuery> => ({
	...(g.base ? { filters: { member: "t.status", op: "notEquals", values: ["late"] } } : {}),
	...(g.total ? { total: true } : {}),
	...(g.fill && g.grain !== undefined ? { fill: "zero" as const } : {}),
	...(g.share ? { calc: [SHARE] } : {}),
	...(g.top === "limit" || g.top === "other"
		? { order: [{ by: "m1", dir: "desc" as const }], limit: 2 }
		: {}),
	...(g.top === "other" ? { other: true } : {}),
});

const queryArb = fc
	.record({
		measures: measuresArb,
		dims: fc.subarray(FIELDS, { maxLength: 2 }),
		grain: fc.constantFrom(undefined, "day", "week", "month", "hour"),
		range: rangeArb,
		compare: fc.constantFrom(undefined, "previous_period" as const),
		base: fc.boolean(),
		total: fc.boolean(),
		fill: fc.boolean(),
		share: fc.boolean(),
		top: fc.constantFrom(undefined, "limit", "other", "own"),
	})
	.map((g): WireQuery => {
		const dimensions = g.dims.map((member, i) => ({
			id: `d${i + 1}` as const,
			member,
			...(g.top === "own" && i === 0 ? { limit: 2, other: true } : {}),
		}));
		const time: NonNullable<WireQuery["time"]> = {
			dimension: "t.createdAt",
			...(g.grain === undefined ? {} : { grain: g.grain }),
			range: g.range,
			...(g.compare === undefined ? {} : { compare: g.compare }),
		};
		return {
			kind: "aggregate",
			source: "t",
			measures: g.measures,
			...(dimensions.length === 0 ? {} : { dimensions }),
			time,
			...shapeOf(g),
		};
	});

const pickArb = fc.oneof(
	fc.record({
		member: fc.constant("t.channel"),
		op: fc.constant("equals"),
		values: fc.constant(["email"]),
	}),
	fc.record({
		member: fc.constant("t.team"),
		op: fc.constant("in"),
		values: fc.constant(["a", "b"]),
	}),
	fc.record({
		member: fc.constant("t.vip"),
		op: fc.constant("equals"),
		values: fc.constant([true]),
	}),
	fc.record({
		member: fc.constant("t.team"),
		op: fc.constant("notEquals"),
		values: fc.constant(["a"]),
	}),
) as fc.Arbitrary<WireFilter>;

const caseArb = fc.record({
	query: queryArb,
	picks: fc.array(pickArb, { maxLength: 2 }),
	viewer: fc.constantFrom(...VIEWERS),
	locks: fc.constantFrom(...LOCKS),
	calendar: fc.constantFrom(...CALENDARS),
});

/** The slice a server reads for a tile: the tile's fields and the controls', by day, over its days. */
function sliceFor(
	query: WireQuery,
	fit: Exclude<ReturnType<typeof localFit>, { unfit: Unfit }>,
): Slice {
	const fields = [...new Set([...fit.dimensions, ...CONTROLS])];
	return {
		source: query.source,
		clock: query.time?.dimension ?? "",
		...(query.filters === undefined ? {} : { filters: query.filters }),
		fields,
		columns: fit.columns,
		range: { from: formatTextTime(fit.span.from), to: formatTextTime(fit.span.to) },
	};
}

const withPicks = (query: WireQuery, picks: readonly WireFilter[]): WireQuery => {
	const parts = [...(query.filters === undefined ? [] : [query.filters]), ...picks];
	const [only, ...more] = parts;
	return only === undefined
		? query
		: { ...query, filters: more.length === 0 ? only : { all: parts } };
};

describe("local answers", () => {
	it("equal the oracle's answer of the tile with its picks, wherever a slice answers", async () => {
		const seen = { local: 0, server: new Map<string, number>() };
		await fc.assert(
			fc.asyncProperty(caseArb, async ({ query, picks, viewer, locks, calendar }) => {
				const fit = localFit(model, query, { now: NOW, calendar, other: true });
				if ("unfit" in fit) {
					seen.server.set(fit.unfit, (seen.server.get(fit.unfit) ?? 0) + 1);
					return;
				}
				const slice = sliceFor(query, fit);
				const read = { model, principal: viewer, locks, now: NOW, calendar };
				const { answer } = await readQuery(
					{ ...read, query: sliceQuery(slice) },
					customReader(memorySource(TABLES), CONTEXT),
				);
				const rows = sliceRows(slice, answer, calendar);
				expect(rows).toBeDefined();
				if (rows === undefined) return;
				const local = await answerLocally({ model, slice: rows, query, picked: picks, now: NOW });
				expect(local).toBeDefined();
				const { columns: _columns, ...expected } = evaluate({
					...read,
					query: withPicks(query, picks),
					data: DATA,
				});
				// Floats to nine significant digits, as the conformance kit compares them: sums in another order.
				expect(rounded(local?.answer)).toEqual(rounded(expected));
				seen.local++;
			}),
			{ seed: 20261209, numRuns: 400 },
		);
		// Enough cases are answered locally for the law to mean something.
		expect(seen.local).toBeGreaterThan(100);
	});

	// Plainly, and with Other and a total: there a sum is read beside a count of its values.
	const EMPTY: Pick<WireQuery, "limit" | "other">[] = [{}, { limit: 1, other: true }];
	it.each(EMPTY)(
		"reads a count of no rows as 0 in a formula, as the server does (%#)",
		async (more) => {
			const calendar = CALENDARS[0];
			const query: WireQuery = {
				kind: "aggregate",
				source: "t",
				measures: [{ id: "m1", measure: "t.count" }],
				time: {
					dimension: "t.createdAt",
					range: { last: 7, unit: "day", includeCurrent: false },
				},
				calc: [{ id: "c1", formula: { op: "+", args: [{ ref: "m1" }, { lit: 1 }] } }],
				...more,
			};
			const fit = localFit(model, query, { now: NOW, calendar, other: true });
			if ("unfit" in fit) throw new Error(fit.unfit);
			const slice = sliceFor(query, fit);
			const read = { model, principal: VIEWERS[0], locks: [], now: NOW, calendar };
			const { answer } = await readQuery(
				{ ...read, query: sliceQuery(slice) },
				customReader(memorySource(TABLES), CONTEXT),
			);
			const rows = sliceRows(slice, answer, calendar);
			if (rows === undefined) throw new Error("The slice did not read.");
			const none = [{ member: "t.team", op: "equals", values: ["nobody"] } as const];
			const local = await answerLocally({ model, slice: rows, query, picked: none, now: NOW });
			const { columns: _c, ...expected } = evaluate({
				...read,
				query: withPicks(query, none),
				data: DATA,
			});
			expect(rounded(local?.answer)).toEqual(rounded(expected));
		},
	);

	it("leaves measures that do not combine to the server", () => {
		const calendar = CALENDARS[0];
		for (const measure of ["t.waitP50", "t.avgWait", "t.people"]) {
			const query: WireQuery = {
				kind: "aggregate",
				source: "t",
				measures: [{ id: "m1", measure }],
				time: { dimension: "t.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
			};
			expect(localFit(model, query, { now: NOW, calendar })).toEqual({ unfit: "measure" });
		}
	});

	it("leaves a tile grouped by a field compared without case to the server", () => {
		const calendar = CALENDARS[0];
		const query: WireQuery = {
			kind: "aggregate",
			source: "t",
			measures: [{ id: "m1", measure: "t.count" }],
			dimensions: [{ id: "d1", member: "t.channel" }],
			time: { dimension: "t.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
		};
		expect(localFit(model, query, { now: NOW, calendar })).toEqual({ unfit: "dimension" });
		const picked = {
			...query,
			dimensions: [{ id: "d1" as const, member: "t.team" }],
			filters: EMAIL,
		};
		expect(localFit(model, picked, { now: NOW, calendar })).not.toHaveProperty("unfit");
	});

	it("leaves it to the server when asked directly, past the planner, too", async () => {
		const calendar = CALENDARS[0];
		const slice: Slice = {
			source: "t",
			clock: "t.createdAt",
			fields: ["t.channel"],
			columns: [{ measure: "t.count" }],
			range: { from: "2026-11-05T00:00:00.000000Z", to: "2026-11-11T15:31:00.000000Z" },
		};
		const query: WireQuery = {
			kind: "aggregate",
			source: "t",
			measures: [{ id: "m1", measure: "t.count" }],
			dimensions: [{ id: "d1", member: "t.channel" }],
			time: { dimension: "t.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
		};
		const rows = { slice, calendar, rows: [], narrowed: new Map(), whole: new Map() };
		expect(
			await answerLocally({ model, slice: rows, query, picked: [], now: NOW }),
		).toBeUndefined();
	});
});

/** A dashboard of the generated source: its filter controls, its own filter, six tiles. */
const DOC: Doc = {
	specVersion: 1,
	meta: { title: "Local" },
	tabs: [{ id: "tab", title: "Tab", layout: [] }],
	controls: [
		{
			id: "dates",
			label: "Dates",
			kind: "date_range",
			presets: [
				{ last: 7, unit: "day", includeCurrent: true },
				{ last: 30, unit: "day", includeCurrent: false },
			],
		},
		{
			id: "channel",
			label: "Channel",
			kind: "filter",
			member: "t.channel",
			ops: ["equals", "in"],
			multi: true,
		},
		{
			id: "team",
			label: "Team",
			kind: "filter",
			member: "t.team",
			ops: ["equals", "in", "notEquals"],
			multi: true,
		},
		{ id: "vip", label: "VIP", kind: "filter", member: "t.vip", ops: ["equals"], multi: false },
		{ id: "where", label: "Filters", kind: "filters" },
	],
	scope: {
		bySource: { t: { id: "s1", member: "t.status", op: "notEquals", values: ["late"] } },
		dateRange: { last: 30, unit: "day", includeCurrent: true },
	},
	widgets: Object.fromEntries(
		(
			[
				["count", { measures: [{ id: "m1", measure: "t.count" }] }],
				[
					"trend",
					{
						measures: [
							{ id: "m1", measure: "t.count" },
							{ id: "m2", measure: "t.cost" },
						],
						grain: "week",
					},
				],
				["byTeam", { measures: [{ id: "m1", measure: "t.share" }], dims: ["t.team"] }],
				["top", { measures: [{ id: "m1", measure: "t.wait" }], dims: ["t.priority"], top: true }],
				[
					"longest",
					{
						measures: [
							{ id: "m1", measure: "t.longest" },
							{ id: "m2", measure: "t.first" },
						],
						dims: ["t.status"],
					},
				],
				["byChannel", { measures: [{ id: "m1", measure: "t.count" }], dims: ["t.channel"] }],
				["median", { measures: [{ id: "m1", measure: "t.waitP50" }] }],
				["kept", { measures: [{ id: "m1", measure: "t.count" }], keep: true }],
			] as const
		).map(([id, w]) => [
			id,
			{
				kind: "table",
				title: id,
				...("keep" in w ? { display: { keepFilters: true } } : {}),
				queries: {
					main: {
						kind: "aggregate",
						source: "t",
						measures: w.measures,
						...("dims" in w
							? { dimensions: w.dims.map((member, i) => ({ id: `d${i + 1}`, member })) }
							: {}),
						time: {
							dimension: "t.createdAt",
							...("grain" in w ? { grain: w.grain } : {}),
							range: { last: 30, unit: "day", includeCurrent: true },
						},
						...("top" in w ? { order: [{ id: "o1", by: "m1", dir: "desc" }], limit: 2 } : {}),
					},
				},
			},
		]),
	) as Doc["widgets"],
};

/** The picks a viewer may set on the dashboard: dates, each control, a filter tree for the source. */
const picksArb = fc.record(
	{
		dates: fc.constantFrom(
			{ last: 7, unit: "day" as const, includeCurrent: true },
			{ last: 30, unit: "day" as const, includeCurrent: false },
		),
		channel: fc.constantFrom(
			{ op: "in" as const, values: ["Email", "Chat"] },
			{ op: "equals" as const, values: ["Phone"] },
		),
		team: fc.constantFrom(
			{ op: "notEquals" as const, values: ["a"] },
			{ op: "equals" as const, values: ["b"] },
		),
		vip: fc.constant({ op: "equals" as const, values: [true] }),
		where: fc.constantFrom(
			// Held in the browser: conditions on fields a slice holds, OR and NOT among them.
			{
				bySource: {
					t: {
						any: [
							{ member: "t.priority", op: "equals", values: [1] },
							{ not: { member: "t.status", op: "equals", values: ["open"] } },
						],
					},
				},
			},
			// Read by the server: a field whose groups do not add up, beside a held one.
			{
				bySource: {
					t: {
						all: [
							{ member: "t.squad", op: "in", values: ["a", "b"] },
							{ member: "t.priority", op: "notEquals", values: [3] },
						],
					},
				},
			},
		),
	},
	{ requiredKeys: [] },
);

/** Whether a plan's slices come in the order of their first tiles: slice 0 first, then 1, and so on. */
const slicesInTileOrder = (plan: ReturnType<typeof planLocal>) => {
	const first = [...new Set(plan.tiles.flatMap((t) => ("slice" in t ? [t.slice] : [])))];
	return first.every((slice, i) => slice === i);
};

describe("a dashboard answered locally", () => {
	it("answers each planned tile as the server composes it, for every pick", async () => {
		const widgets = Object.keys(DOC.widgets);
		let answered = 0;
		await fc.assert(
			fc.asyncProperty(
				picksArb,
				fc.constantFrom(...VIEWERS),
				fc.constantFrom(...CALENDARS),
				async (picks, viewer, calendar) => {
					const plan = planLocal({
						model,
						doc: DOC,
						widgets,
						picks,
						now: NOW,
						calendar,
						other: () => true,
						groups: () => 6,
					});
					expect(plan.tiles.filter((t) => "slice" in t).length).toBeGreaterThanOrEqual(4);
					expect(slicesInTileOrder(plan)).toBe(true);
					const read = { model, principal: viewer, locks: [], now: NOW, calendar };
					const rows = await Promise.all(
						plan.slices.map(async (slice) => {
							const { answer } = await readQuery(
								{ ...read, query: sliceQuery(slice) },
								customReader(memorySource(TABLES), CONTEXT),
							);
							return sliceRows(slice, answer, calendar);
						}),
					);
					const checks = plan.tiles.map(async (tile) => {
						if (!("slice" in tile)) return;
						const slice = rows[tile.slice];
						if (slice === undefined) throw new Error("A slice was refused.");
						const { query, picked } = tileForSlice(model, DOC, tile.widgetId, { picks });
						const local = await answerLocally({ model, slice, query, picked, now: NOW });
						const composed = composeTile({ model, doc: DOC, widgetId: tile.widgetId, picks }).query;
						const { columns: _c, ...expected } = evaluate({ ...read, query: composed, data: DATA });
						expect(rounded(local?.answer)).toEqual(rounded(expected));
						answered++;
					});
					await Promise.all(checks);
				},
			),
			{ seed: 20261209, numRuns: 40 },
		);
		expect(answered).toBeGreaterThan(100);
	});
	it("answers later picks from slices read under earlier ones, with the client's model, as the server would", async () => {
		const widgets = Object.keys(DOC.widgets);
		let answered = 0;
		let moved = 0;
		await fc.assert(
			fc.asyncProperty(
				picksArb,
				picksArb,
				fc.constantFrom(...VIEWERS),
				fc.constantFrom(...CALENDARS),
				async (first, later, viewer, calendar) => {
					const at = { model, doc: DOC, widgets, now: NOW, calendar };
					const plan = planLocal({ ...at, picks: first, other: () => true, groups: () => 6 });
					const read = { model, principal: viewer, locks: [], now: NOW, calendar };
					const rows = await Promise.all(
						plan.slices.map(async (slice) => {
							const { answer } = await readQuery(
								{ ...read, query: sliceQuery(slice) },
								customReader(memorySource(TABLES), CONTEXT),
							);
							return sliceRows(slice, answer, calendar);
						}),
					);
					// What a client holds: the slices' rows and the model of them, nothing else.
					const client = localModel(model, {
						doc: DOC,
						slices: plan.slices,
						picks: first,
						measures: plan.measures,
					});
					const checks = plan.tiles.map(async (tile) => {
						const slice = "slice" in tile ? rows[tile.slice] : undefined;
						if (slice === undefined) return;
						let asked: ReturnType<typeof tileForSlice>;
						try {
							asked = tileForSlice(client, DOC, tile.widgetId, { picks: later });
						} catch {
							// A pick the client's model cannot compose is the server's.
							return;
						}
						const local = await answerLocally({ ...asked, model: client, slice, now: NOW });
						if (local === undefined) return;
						const composed = composeTile({
							model,
							doc: DOC,
							widgetId: tile.widgetId,
							picks: later,
						});
						const { columns: _c, ...expected } = evaluate({
							...read,
							query: composed.query,
							data: DATA,
						});
						expect(rounded(local.answer)).toEqual(rounded(expected));
						answered++;
						if (JSON.stringify(first) !== JSON.stringify(later)) moved++;
					});
					await Promise.all(checks);
				},
			),
			{ seed: 20261210, numRuns: 60 },
		);
		// Enough later picks are answered from earlier slices for the law to mean something.
		expect(answered).toBeGreaterThan(60);
		expect(moved).toBeGreaterThan(40);
	});
});

describe("the slices a tab is planned on", () => {
	const calendar = CALENDARS[0];
	const widgets = Object.keys(DOC.widgets);
	const at = { model, doc: DOC, widgets, now: NOW, calendar };

	it("keeps tiles that end now apart from tiles that end on a later day: neither slice is cut for the other", () => {
		const day = (to: string) => ({ from: "2026-10-01T00:00:00Z", to });
		const tile = (range: object) => ({
			kind: "table",
			title: "t",
			display: { keepFilters: true },
			queries: {
				main: {
					kind: "aggregate",
					source: "t",
					measures: [{ id: "m1", measure: "t.count" }],
					time: { dimension: "t.createdAt", range },
				},
			},
		});
		const doc = {
			...DOC,
			scope: { bySource: {} },
			widgets: {
				soFar: tile({ last: 7, unit: "day", includeCurrent: true }),
				later: tile(day("2027-01-01T00:00:00Z")),
				earlier: tile(day("2026-11-01T00:00:00Z")),
			},
		} as Doc;
		const plan = planLocal({ ...at, doc, widgets: ["soFar", "later", "earlier"] });
		const sliceOf = (id: string) => {
			const t = plan.tiles.find((p) => p.widgetId === id);
			return t !== undefined && "slice" in t ? t.slice : undefined;
		};
		expect(sliceOf("soFar")).toBeDefined();
		// The two that end on a day share one slice; the one that ends now has its own.
		expect(sliceOf("later")).toBe(sliceOf("earlier"));
		expect(sliceOf("soFar")).not.toBe(sliceOf("later"));
		expect(plan.slices[sliceOf("soFar") ?? -1]?.range.to).toBe(formatTextTime(momentMicros(ENDS)));
	});

	it("lists the slices in the order of their first tiles, however the tiles split among them", () => {
		const tile = (dims: string[], range: object) => ({
			kind: "table",
			title: "t",
			display: { keepFilters: true },
			queries: {
				main: {
					kind: "aggregate",
					source: "t",
					measures: [{ id: "m1", measure: "t.count" }],
					dimensions: dims.map((member, i) => ({ id: `d${String(i + 1)}`, member })),
					time: { dimension: "t.createdAt", range },
				},
			},
		});
		const now = { last: 7, unit: "day", includeCurrent: true };
		const days = { from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" };
		const doc = {
			...DOC,
			scope: { bySource: {} },
			// One field a slice: the third tile shares the first's range but not its slice.
			widgets: {
				a: tile(["t.team"], now),
				b: tile(["t.team"], days),
				c: tile(["t.status"], now),
			},
		} as Doc;
		const plan = planLocal({ ...at, doc, widgets: ["a", "b", "c"], groups: () => 2 });
		expect(plan.tiles.map((t) => ("slice" in t ? t.slice : t.unfit))).toEqual([0, 1, 2]);
		expect(slicesInTileOrder(plan)).toBe(true);
	});

	it("puts no field the viewer may not read in a slice, and names its control on each tile that takes picks", () => {
		// With every field read, a slice holds the VIP control's field; without it, none does.
		expect(planLocal(at).slices.flatMap((s) => s.fields)).toContain("t.vip");
		const plan = planLocal({ ...at, reads: (member) => member !== "t.vip" });
		expect(plan.slices.flatMap((s) => s.fields)).not.toContain("t.vip");
		const local = plan.tiles.filter((t) => "slice" in t);
		expect(local.length).toBeGreaterThanOrEqual(4);
		for (const t of local)
			expect("unheld" in t ? t.unheld : undefined).toEqual(
				t.widgetId === "kept" ? undefined : ["vip"],
			);
	});

	it("leaves a tile to the server while a control it cannot apply is picked", () => {
		const reads = (member: string) => member !== "t.vip";
		const picks = { vip: { op: "equals" as const, values: [true] } };
		const plan = planLocal({ ...at, picks, reads });
		const count = plan.tiles.find((t) => t.widgetId === "count");
		const kept = plan.tiles.find((t) => t.widgetId === "kept");
		// The pick keeps it on the server, not the tile: other picks may be answered here.
		expect(count).toEqual({ widgetId: "count", unfit: "control", picked: true });
		// A tile no slice answers under any picks says so: it is never read for again.
		expect(plan.tiles.find((t) => t.widgetId === "median")).toEqual({
			widgetId: "median",
			unfit: "measure",
		});
		// A widget that keeps its own filters takes no pick: it is still answered here.
		expect(kept !== undefined && "slice" in kept).toBe(true);
	});

	it("gives a client only the ratios its tiles name", () => {
		const plan = planLocal(at);
		expect(plan.measures).toContain("t.share");
		const held = { doc: DOC, slices: plan.slices };
		const named = localModel(model, { ...held, measures: plan.measures });
		const unnamed = localModel(model, { ...held, measures: [] });
		expect(Object.keys(named.sources.t?.measures ?? {})).toContain("share");
		expect(Object.keys(unnamed.sources.t?.measures ?? {})).not.toContain("share");
		// A hidden ratio a tile names is held all the same: the tile is answered, not asked for again.
		const hidden = defineModel({
			...model,
			sources: {
				t: {
					...model.sources.t,
					measures: {
						...model.sources.t.measures,
						share: { ...model.sources.t.measures.share, hidden: true },
					},
				},
			},
		});
		const again = planLocal({ ...at, model: hidden });
		const client = localModel(hidden, { doc: DOC, slices: again.slices, measures: again.measures });
		expect(Object.keys(client.sources.t?.measures ?? {})).toContain("share");
	});
});

describe("a tight group limit", () => {
	it("keeps the fields the picks narrow by in the slice, and leaves out a control's field first", () => {
		const calendar = CALENDARS[0];
		const tile = (dims: string[]) => ({
			kind: "table",
			title: "t",
			queries: {
				main: {
					kind: "aggregate",
					source: "t",
					measures: [{ id: "m1", measure: "t.count" }],
					dimensions: dims.map((member, i) => ({ id: `d${i + 1}`, member })),
					time: {
						dimension: "t.createdAt",
						range: { last: 7, unit: "day", includeCurrent: false },
					},
				},
			},
		});
		const doc = {
			...DOC,
			scope: { bySource: {} },
			widgets: { a: tile(["t.channel"]), b: tile(["t.team"]) },
		} as Doc;
		const where: SourceFilters = {
			bySource: { t: { member: "t.priority", op: "equals", values: [1] } },
		};
		// Three groups at most: the day, and two fields.
		const plan = planLocal({
			model,
			doc,
			widgets: ["a", "b"],
			picks: { where },
			now: NOW,
			calendar,
			groups: () => 3,
		});
		for (const t of plan.tiles) {
			if (!("slice" in t)) continue;
			expect(plan.slices[t.slice]?.fields).toContain("t.priority");
		}
		expect(plan.slices.every((s) => s.fields.length <= 2)).toBe(true);
		expect(slicesInTileOrder(plan)).toBe(true);
	});
});

describe("fields whose groups do not add up", () => {
	// A field marked `total: false` (a row under several values, or rows left out of its groups):
	// a slice holds it only for tiles grouped by it, and a pick on it is local only for those.
	const overlapping = defineModel({
		...model,
		sources: {
			t: {
				...model.sources.t,
				dimensions: {
					...model.sources.t.dimensions,
					team: { ...model.sources.t.dimensions.team, total: false },
				},
			},
		},
	});
	const calendar = CALENDARS[0];
	const range = { last: 7, unit: "day" as const, includeCurrent: true };
	const TEAM: WireFilter = { member: "t.team", op: "equals", values: ["a"] };
	const pick = [TEAM];
	const slice: Slice = {
		source: "t",
		clock: "t.createdAt",
		fields: ["t.status", "t.team"],
		columns: [{ measure: "t.count" }],
		range: { from: "2026-11-05T00:00:00.000000Z", to: "2026-11-11T15:31:00.000000Z" },
	};
	const rows = { slice, calendar, rows: [], narrowed: new Map(), whole: new Map() };
	const q = (dims: string[]): WireQuery => ({
		kind: "aggregate",
		source: "t",
		measures: [{ id: "m1", measure: "t.count" }],
		dimensions: dims.map((member, i) => ({ id: `d${i + 1}` as const, member })),
		time: { dimension: "t.createdAt", range },
	});

	it("reads a pick on one into the slice, never in the browser", async () => {
		const byStatus = await answerLocally({
			model: overlapping,
			slice: rows,
			query: q(["t.status"]),
			picked: pick,
			now: NOW,
		});
		const byTeam = await answerLocally({
			model: overlapping,
			slice: rows,
			query: q(["t.team"]),
			picked: pick,
			now: NOW,
		});
		const read = await answerLocally({
			model: overlapping,
			slice: { ...rows, slice: { ...slice, fields: ["t.status"], filters: TEAM } },
			query: q(["t.status"]),
			picked: pick,
			now: NOW,
		});
		expect(byStatus).toBeUndefined();
		expect(byTeam).toBeUndefined();
		expect(read).toBeDefined();
	});

	it("leaves a total, Other or a share of the whole over one to the server", () => {
		const wholes: Partial<WireQuery>[] = [
			{ total: true },
			{ limit: 1, other: true },
			{ calc: [SHARE] },
		];
		const fits = wholes.map((more) =>
			localFit(overlapping, { ...q(["t.team"]), ...more }, { now: NOW, calendar }),
		);
		expect(fits).toEqual(wholes.map(() => ({ unfit: "overlap" })));
	});

	it("names it as a field the tile's slice must group by", () => {
		const fit = localFit(overlapping, q(["t.team"]), { now: NOW, calendar });
		expect("unfit" in fit ? fit : fit.overlapping).toEqual(["t.team"]);
	});
});
