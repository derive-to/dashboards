/**
 * This oracle owns `answerLocally`'s promise that a tile answered in the browser, from a slice
 * the server read once, is the server's answer of that tile under the viewer's picks, and that
 * the slice answers nothing it cannot. It owns `src/local/slice.ts#answerLocally`.
 *
 * ```ts
 * answerLocally({ model, slice, query, picked, now }) // → the oracle's answer of query AND picked
 * answerLocally({ ...a, query: grouped by a field compared without case }) // → undefined
 * answerLocally({ ...a, picked: [a pick on a field the slice does not hold] }) // → undefined
 * answerLocally({ ...a, slice: read from a later day than the query starts }) // → undefined
 * answerLocally({ ...a, query: a float sum, or a cost whose day sums past 10^38 }) // → undefined
 * ```
 *
 * Why is a tile grouped by a case-insensitive field never answered from a slice that holds the
 * field? Its label is the least spelling of the rows read: over the slice's days "Paid" may be
 * least while the tile's own days hold only "paid", so the labels would differ though every
 * number agrees.
 *
 * Three parts make the promise. The slice: grouped rows by day, each field the tiles group or the
 * picks narrow by, each column a measure (or a measure's own filter) whose groups combine, under
 * the tile's own filter. The narrowing: a pick on a field the slice holds is applied to its rows in
 * the browser (AND, OR, NOT, every operator), and kept for the next pick on the same rows; one on a
 * field it does not hold cannot be. The recomposition: the tile's own query read over the narrowed
 * rows by the kit's engine, as the server composes it: buckets by day, week or month, a ratio from
 * its two sums, a total, Other past a limit, a share of the total, a comparison.
 *
 * The laws, from .changeset/local-answers.md ("A local answer is the server's: the same rows,
 * columns, buckets, comparison and whole") and docs/react.md, "Answer tiles in the browser" ("A
 * tile grouped by a field compared without case is the server's"; "a pick on a field a slice
 * does not hold ... is answered by the server"). The same answer: for every tile a slice holds
 * and every pick it can apply, in any order on the same rows, the answer equals the oracle's
 * answer of the tile with the picks ANDed in, over the raw rows; empty results, one row and mixed
 * spellings included. A broken law shows numbers or labels the server would not. The refusals: the
 * slice answers exactly when the tile groups by no case-insensitive field, every pick's field is
 * in the slice, and the slice's days cover the tile's; a broken law draws an answer the server's
 * would differ from, or leaves to the server a tile the slice holds.
 *
 * The model is the kit's reference evaluator (`src/oracle`), which reads raw rows and shares no
 * code with the local path (the slice's rows, `memorySource`, `readQuery`); it predicts the
 * refusal from the history alone. The histories vary the rows (none to thirty, two spellings of
 * one value), the tile's fields, measures, grain, total, limit and Other, share of the total, own
 * filter, range and comparison, up to two picks of every shape, held or not, a slice read from a
 * day too late, a float sum, costs near the operand bound (one, or two in one day's group), and a
 * second and third answer from the same rows (the picks dropped, then given again). The driver reads the slice as the server would (the evaluator over the slice's grouped
 * query), then asks `answerLocally`; it observes whether each ask answered and, where it did, the
 * answer, floats to nine significant digits as the conformance kit compares.
 *
 * Limits: one source, one viewer, no lock; no field reached through a join and no field whose
 * groups do not add up (both kept out of slices by the planner); a comparison over whole days
 * only (one of a range that ends now is the planner's to refuse); the slice is built from the tile
 * as the planner builds it for one tile, and read by the evaluator as the server's stand-in.
 */
import { differs, type Observation, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";
import { rounded } from "../src/conformance/check";
import { defineModel, type WireQuery } from "../src/index";
import { answerLocally, type Column, type Slice, sliceQuery, sliceRows } from "../src/local/slice";
import { type DataRow, evaluate } from "../src/oracle/index";
import type { WireFilter } from "../src/query/filter";
import { formatTextTime } from "../src/time/instant";
import { Temporal } from "../src/time/temporal";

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
				waited: { kind: "sum", of: "wait", numeric: "float", merge: "sum" },
				longest: { kind: "max", of: "wait", numeric: "float", merge: "max" },
				first: { kind: "min", of: "wait", numeric: "float", merge: "min" },
				share: { kind: "ratio", numerator: "handled", denominator: "count", merge: "none" },
			},
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				team: { kind: "string", column: "team", collation: "binary" },
				channel: { kind: "string", column: "channel", collation: "ci" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
	},
});

const NOW = Temporal.Instant.from("2026-11-11T15:30:00Z");
const DAY_MS = 86_400_000;
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const principal = { channel: "user", viewer: { id: "u1", tenant: { org: "o1" } } } as const;

const FIELDS = ["t.status", "t.team", "t.channel"] as const;
type Field = (typeof FIELDS)[number];
const VALUES: Record<Field, readonly string[]> = {
	"t.status": ["done", "open"],
	"t.team": ["a", "b"],
	"t.channel": ["email", "Chat"],
};

/** The tile's measures: each a measure, one with a filter of its own. */
const TEAM_A: WireFilter = { member: "t.team", op: "equals", values: ["a"] };
type Measure = "count" | "cost" | "waited" | "share" | "longest" | "first" | "count of team a";
const MEASURES: Readonly<Record<Measure, { measure: string; filter?: WireFilter }>> = {
	count: { measure: "t.count" },
	cost: { measure: "t.cost" },
	waited: { measure: "t.waited" },
	share: { measure: "t.share" },
	longest: { measure: "t.longest" },
	first: { measure: "t.first" },
	"count of team a": {
		measure: "t.count",
		filter: TEAM_A,
	},
};

/**
 * The tile's range: the last days up to now, or up to today's start; whole days compared with the
 * period before or the year before. A comparison of a range that ends now starts and ends inside a
 * day: the planner leaves it to the server before any slice is read (`localFit`, unfit "range").
 */
type Range = "to now" | "to today" | "to today, the period before" | "to today, the year before";
type Grain = "none" | "day" | "week" | "month";
type PickShape = "equals" | "in" | "notEquals" | "set" | "notSet" | "any" | "not";
type Pick = { shape: PickShape; field: Field; value: number };

type Row = {
	status: string;
	team: string;
	channel: string | null;
	cents: number | null;
	wait: number | null;
	day: number;
	hour: number;
};
type History = {
	rows: Row[];
	dims: Field[];
	measures: Measure[];
	grain: Grain;
	days: 7 | 14 | 40;
	range: Range;
	/** Groups past the first `limit` (0: none) dropped, or folded into Other. */
	limit: 0 | 1 | 2;
	other: boolean;
	total: boolean;
	/** The first measure's share of the total, as a calculation beside it. */
	share: boolean;
	/** The tile's own filter: never the open tasks. */
	own: boolean;
	picks: Pick[];
	held: boolean;
	late: boolean;
	/** The same rows answer again: without the picks, then with them. */
	again: boolean;
	/**
	 * Rows of a cost near the operand bound (6 × 10^37 minor units), all in one group of one day:
	 * two of them sum past the bound in the slice's row for that day, though each row is below it.
	 */
	big: 0 | 1 | 2;
};

const row = fc.record({
	status: fc.constantFrom("done", "open"),
	team: fc.constantFrom("a", "b"),
	// Two spellings of one value: a field compared without case groups them as one.
	channel: fc.constantFrom("Email", "email", "Chat", null),
	cents: fc.option(fc.integer({ min: 0, max: 99_999 }), { nil: null }),
	wait: fc.option(fc.integer({ min: 0, max: 3600 }), { nil: null }),
	day: fc.nat(80),
	hour: fc.nat(23),
});
const pickArb = fc.record({
	shape: fc.constantFrom<PickShape>("equals", "in", "notEquals", "set", "notSet", "any", "not"),
	field: fc.constantFrom(...FIELDS),
	value: fc.nat(1),
});
const histories: fc.Arbitrary<History> = fc.record({
	rows: fc.array(row, { maxLength: 30 }),
	dims: fc.subarray([...FIELDS], { maxLength: 2 }),
	measures: fc.subarray(Object.keys(MEASURES) as Measure[], { minLength: 1, maxLength: 3 }),
	grain: fc.constantFrom<Grain>("none", "day", "week", "month"),
	days: fc.constantFrom(7 as const, 14 as const, 40 as const),
	range: fc.constantFrom<Range>(
		"to now",
		"to today",
		"to today, the period before",
		"to today, the year before",
	),
	limit: fc.constantFrom(0 as const, 1 as const, 2 as const),
	other: fc.boolean(),
	total: fc.boolean(),
	share: fc.boolean(),
	own: fc.boolean(),
	picks: fc.array(pickArb, { maxLength: 2 }),
	held: fc.boolean(),
	late: fc.boolean(),
	again: fc.boolean(),
	big: fc.constantFrom(0 as const, 0 as const, 1 as const, 2 as const),
});

/** A cost of 6 × 10^37 cents: below the operand bound, as every row is; two of them are not. */
const BIG_COST = `6${"0".repeat(35)}.00`;
const bigRows = (h: History): DataRow[] =>
	Array.from({ length: h.big }, (_, i) => ({
		id: `big${String(i)}`,
		org_id: "o1",
		status: "done",
		team: "a",
		channel: "Email",
		cost: BIG_COST,
		wait: 1,
		created_at: new Date(NOW.epochMilliseconds - DAY_MS - 3_600_000).toISOString(),
	}));

/** The raw rows, as the server reads them: each a day and hour back from now. */
const dataOf = (h: History): { t: DataRow[] } => ({
	t: [
		...bigRows(h),
		...h.rows.map((r, i) => ({
			id: `r${String(i)}`,
			org_id: "o1",
			status: r.status,
			team: r.team,
			channel: r.channel,
			cost: r.cents === null ? null : (r.cents / 100).toFixed(2),
			wait: r.wait,
			created_at: new Date(
				NOW.epochMilliseconds - r.day * DAY_MS - r.hour * 3_600_000,
			).toISOString(),
		})),
	],
});

const OWN: WireFilter = { member: "t.status", op: "notEquals", values: ["open"] };
const COMPARE = {
	"to now": undefined,
	"to today": undefined,
	"to today, the period before": "previous_period",
	"to today, the year before": "previous_year",
} as const;

function queryOf(h: History): WireQuery {
	const compare = COMPARE[h.range];
	const grouped = h.dims.length > 0;
	return {
		kind: "aggregate",
		source: "t",
		measures: h.measures.map((m, i) => ({
			id: `m${String(i + 1)}` as `m${number}`,
			...MEASURES[m],
		})),
		...(grouped && {
			dimensions: h.dims.map((member, i) => ({ id: `d${String(i + 1)}` as `d${number}`, member })),
		}),
		time: {
			dimension: "t.createdAt",
			range: { last: h.days, unit: "day", includeCurrent: h.range === "to now" },
			...(h.grain === "none" ? {} : { grain: h.grain }),
			...(compare === undefined ? {} : { compare }),
		},
		...(grouped && h.limit > 0 && { limit: h.limit, ...(h.other && { other: true }) }),
		...(h.total && { total: true }),
		...(h.share && {
			calc: [
				{
					id: "c1" as const,
					formula: { op: "/" as const, args: [{ ref: "m1" }, { ref: "m1", of: "total" as const }] },
				},
			],
		}),
		...(h.own && { filters: OWN }),
	};
}

const leaf = (field: Field, value: number, op: "equals" | "notEquals" = "equals"): WireFilter => ({
	member: field,
	op,
	values: [VALUES[field][value] ?? ""],
});

const PICKS: Record<PickShape, (p: Pick) => WireFilter> = {
	equals: (p) => leaf(p.field, p.value),
	notEquals: (p) => leaf(p.field, p.value, "notEquals"),
	in: (p) => ({ member: p.field, op: "in", values: [...VALUES[p.field]] }),
	set: (p) => ({ member: p.field, op: "set", values: [] }),
	notSet: (p) => ({ member: p.field, op: "notSet", values: [] }),
	any: (p) => ({ any: [leaf(p.field, p.value), leaf(p.field, 1 - p.value)] }),
	not: (p) => ({ not: leaf(p.field, p.value) }),
};
const picksOf = (h: History): WireFilter[] => h.picks.map((p) => PICKS[p.shape](p));

/** The asks of one history: its picks, and where it answers again, none and then its picks. */
const asksOf = (h: History): WireFilter[][] =>
	h.again ? [picksOf(h), [], picksOf(h)] : [picksOf(h)];

/**
 * Whether the slice can answer the tile under picks, from the history alone. A float sum never:
 * summed by day first, its rounding is not the rows'. A cost never where a day's row of the slice
 * sums past the operand bound: read back it would be no value, and drop its day.
 */
const answerable = (h: History, picks: readonly WireFilter[]) =>
	!h.measures.includes("waited") &&
	!(h.big === 2 && h.measures.includes("cost")) &&
	!h.dims.includes("t.channel") &&
	(picks.length === 0 || h.held || h.picks.every((p) => h.dims.includes(p.field))) &&
	!h.late;

type Expected = { answered: boolean[]; answers: unknown[] };

/** The oracle's answer of the tile with the picks ANDed in, over the raw rows. */
function oracleAnswer(h: History, picks: readonly WireFilter[]): unknown {
	const query = queryOf(h);
	const parts = [...(query.filters === undefined ? [] : [query.filters]), ...picks];
	const [only, ...more] = parts;
	const filtered: WireQuery =
		only === undefined ? query : { ...query, filters: more.length === 0 ? only : { all: parts } };
	const { columns: _columns, ...answer } = evaluate({
		model,
		principal,
		locks: [],
		now: NOW,
		calendar,
		query: filtered,
		data: dataOf(h),
	});
	return rounded(answer);
}

function expectedOf(h: History): Expected {
	const asks = asksOf(h);
	const answered = asks.map((picks) => answerable(h, picks));
	return {
		answered,
		answers: asks.map((picks, i) => (answered[i] === true ? oracleAnswer(h, picks) : null)),
	};
}

/**
 * The columns the planner reads for each measure: one each, a ratio's two parts, a measure's own
 * filter kept on its column (docs/react.md, "What is local").
 */
const COLUMNS: Record<Measure, Column[]> = {
	count: [{ measure: "t.count" }],
	cost: [{ measure: "t.cost" }],
	waited: [{ measure: "t.waited" }],
	share: [{ measure: "t.handled" }, { measure: "t.count" }],
	longest: [{ measure: "t.longest" }],
	first: [{ measure: "t.first" }],
	"count of team a": [{ measure: "t.count", filter: TEAM_A }],
};

const TODAY_MS = Date.UTC(2026, 10, 11);
const micros = (ms: number) => BigInt(ms) * 1000n;

/**
 * The days the tile reads, worked out here rather than by the planner: the last days up to now or
 * to today's start, and the period or year before where compared. The slice the server reads
 * covers them all, ending where the tile does; one "too late" starts a day after the tile does.
 */
function daysOf(h: History): { from: bigint; to: bigint } {
	// To now reads the minute of now to its end.
	const to = h.range === "to now" ? NOW.epochMilliseconds + 60_000 : TODAY_MS;
	const from = TODAY_MS - (h.range === "to now" ? h.days - 1 : h.days) * DAY_MS;
	const year = new Date(from);
	year.setUTCFullYear(year.getUTCFullYear() - 1);
	const earliest = {
		"to now": from,
		"to today": from,
		"to today, the period before": from - h.days * DAY_MS,
		"to today, the year before": year.getTime(),
	}[h.range];
	return { from: micros(h.late ? from + DAY_MS : earliest), to: micros(to) };
}

/** The slice the server reads for the tile: its fields and the picks' where held, over its days. */
function sliceOf(h: History): Slice {
	const query = queryOf(h);
	const picked = h.held ? h.picks.map((p) => p.field) : [];
	const columns = [
		...new Map(h.measures.flatMap((m) => COLUMNS[m]).map((c) => [JSON.stringify(c), c])).values(),
	];
	const days = daysOf(h);
	return {
		source: "t",
		clock: "t.createdAt",
		...(query.filters === undefined ? {} : { filters: query.filters }),
		fields: [...new Set([...h.dims, ...picked])],
		columns,
		range: { from: formatTextTime(days.from), to: formatTextTime(days.to) },
	};
}

/** The slice's rows, as the server reads them: the evaluator over its grouped query. */
function rowsOf(h: History, slice: Slice) {
	const read = evaluate({
		model,
		principal,
		locks: [],
		now: NOW,
		calendar,
		query: sliceQuery(slice),
		data: dataOf(h),
	});
	const rows = sliceRows(slice, read, calendar);
	if (rows === undefined) throw new Error("The server's read of the slice did not read.");
	return rows;
}

async function drive(h: History, observe: (checkpoint: string, value: unknown) => void) {
	const slice = sliceOf(h);
	const rows = rowsOf(h, slice);
	const answered: boolean[] = [];
	const answers: unknown[] = [];
	try {
		for (const picks of asksOf(h)) {
			// oxlint-disable-next-line no-await-in-loop -- each ask reads the rows the one before narrowed
			const local = await answerLocally({
				model,
				slice: rows,
				query: queryOf(h),
				picked: picks,
				now: NOW,
			});
			answered.push(local !== undefined);
			answers.push(local === undefined ? null : rounded(local.answer));
		}
	} catch (error) {
		// A throw is no answer and no refusal: the check rejects it under either law.
		observe("driver error", error instanceof Error ? error.message : String(error));
	}
	for (const [state, entered] of REACH)
		if (entered(h, answered[0] === true)) observe("reach", state);
	observe("answered", answered);
	observe("answers", answers);
}

/** The states a history enters, read from what it is and whether its first ask answered. */
const REACH: readonly (readonly [string, (h: History, answered: boolean) => boolean])[] = [
	["no rows", (h) => h.rows.length === 0 && h.big === 0],
	["float sum refused", (h, a) => !a && h.measures.includes("waited")],
	["subtotal past the bound refused", (h, a) => !a && h.big === 2 && h.measures.includes("cost")],
	["a cost near the bound answered", (h, a) => a && h.big === 1 && h.measures.includes("cost")],
	["grouped without case", (h, a) => !a && h.dims.includes("t.channel")],
	["slice from a later day", (h, a) => !a && !h.dims.includes("t.channel") && h.late],
	["pick not held", (h, a) => !a && !h.dims.includes("t.channel") && !h.late],
	["answered", (_, a) => a],
	["comparison answered", (h, a) => a && COMPARE[h.range] !== undefined],
	["picked without case", (h, a) => a && h.picks.some((p) => p.field === "t.channel")],
	["answered again on narrowed rows", (h, a) => a && h.again && h.picks.length > 0],
	["Other answered", (h, a) => a && h.dims.length > 0 && h.limit > 0 && h.other],
	["buckets answered", (h, a) => a && h.grain !== "none"],
];

const sameAnswer = "a local answer is the server's";
const refusals = "a slice answers exactly what it holds";

function judge(
	law: string,
	checkpoint: keyof Expected,
	trace: readonly Observation[],
	expected: Expected,
) {
	const actual = new Map(trace.map(({ checkpoint: c, value }) => [c, value]));
	return (
		differs(checkpoint, law, actual.get(checkpoint), expected[checkpoint]) ??
		differs("driver error", law, actual.get("driver error") ?? null, null) ??
		pass
	);
}

function corrupt(checkpoint: string, change: (value: unknown) => unknown) {
	return (trace: readonly Observation[]) =>
		trace.map((entry) =>
			entry.checkpoint === checkpoint ? { ...entry, value: change(entry.value) } : entry,
		);
}

const seed = 20261210;
const base: History = {
	rows: [],
	dims: [],
	measures: ["count"],
	grain: "none",
	days: 7,
	range: "to now",
	limit: 0,
	other: false,
	total: false,
	share: false,
	own: false,
	picks: [],
	held: true,
	late: false,
	again: false,
	big: 0,
};
const STATES = [
	"answered",
	"no rows",
	"comparison answered",
	"picked without case",
	"answered again on narrowed rows",
	"Other answered",
	"buckets answered",
	"grouped without case",
	"pick not held",
	"slice from a later day",
	"float sum refused",
	"subtotal past the bound refused",
	"a cost near the bound answered",
];
/** Answerable: no field compared without case grouped, every pick held, the slice early enough. */
const answering = (h: History): History => ({
	...h,
	measures: h.measures.some((m) => m !== "waited")
		? h.measures.filter((m) => m !== "waited")
		: ["count"],
	dims: h.dims.filter((d) => d !== "t.channel"),
	held: true,
	late: false,
	big: h.big === 2 && h.measures.includes("cost") ? 1 : h.big,
});
const constructed = [
	{
		name: "a tile with no rows",
		enters: ["no rows", "answered"],
		build: (h: History): History => ({ ...answering(h), rows: [], big: 0 }),
	},
	{
		name: "a comparison with a pick on a field compared without case",
		enters: ["answered", "comparison answered", "picked without case"],
		build: (h: History): History => ({
			...answering(h),
			range: "to today, the period before",
			picks: [{ shape: "equals", field: "t.channel", value: 0 }],
		}),
	},
	{
		name: "picks given, dropped and given again on the same rows",
		enters: ["answered", "answered again on narrowed rows"],
		build: (h: History): History => ({
			...answering(h),
			picks: [{ shape: "any", field: "t.team", value: 0 }],
			again: true,
		}),
	},
	{
		name: "Other past a limit, by week",
		enters: ["answered", "Other answered", "buckets answered"],
		build: (h: History): History => ({
			...answering(h),
			dims: ["t.status"],
			limit: 1,
			other: true,
			grain: "week",
		}),
	},
	{
		name: "a tile grouped by a field compared without case",
		enters: ["grouped without case"],
		build: (h: History): History => ({ ...h, dims: ["t.channel"], late: false }),
	},
	{
		name: "a pick on a field the slice does not hold",
		enters: ["pick not held"],
		build: (h: History): History => ({
			...h,
			dims: ["t.status"],
			picks: [{ shape: "equals", field: "t.team", value: 1 }],
			held: false,
			late: false,
		}),
	},
	{
		name: "a float sum",
		enters: ["float sum refused"],
		build: (h: History): History => ({ ...answering(h), measures: ["waited", "count"] }),
	},
	{
		name: "two costs whose day sums past the bound",
		enters: ["subtotal past the bound refused"],
		build: (h: History): History => ({ ...answering(h), measures: ["cost"], big: 2 }),
	},
	{
		name: "a cost near the bound",
		enters: ["answered", "a cost near the bound answered"],
		build: (h: History): History => ({ ...answering(h), measures: ["cost", "count"], big: 1 }),
	},
	{
		name: "a slice read from a day after the tile starts",
		enters: ["slice from a later day"],
		build: (h: History): History => ({ ...answering(h), late: true }),
	},
];
const sharedHistories = {
	arbitrary: histories,
	fixedSeeds: [seed],
	runs: 100,
	bases: 2,
	states: STATES,
	constructed,
	fixed: [{ name: "one count over no rows", history: base }],
};
const LIMITS =
	"One source, one viewer, no lock, at most two picks, two fields, no join, every field adding up; the slice is built from the tile as the planner builds it for one tile, and read by the evaluator as the server's stand-in. Slices the planner shares between tiles are the planner laws' (laws/local-answers.laws.test.ts, a dashboard answered locally).";

oracleProperty({
	id: "local-answers-same-answer",
	owns: ["src/local/slice.ts#answerLocally"],
	// A shortcut (a cache, a check that skips work) changes no answer: its cost is the law here.
	work: { ratio: 1 },
	law: {
		statement:
			"For every tile a slice holds and every pick it can apply, in any order on the same rows, answerLocally's answer equals the oracle's answer of the tile with the picks ANDed in, over the raw rows.",
		authority:
			".changeset/local-answers.md: a local answer is the server's (the same rows, columns, buckets, comparison and whole); docs/react.md, Answer tiles in the browser",
		limits: LIMITS,
	},
	histories: sharedHistories,
	model: (h) => expectedOf(h),
	driver: drive,
	check: (_h, trace, expected) => judge(sameAnswer, "answers", trace, expected),
	calibrations: [
		{
			name: "a count one more than the rows",
			law: sameAnswer,
			history: { fixed: "one count over no rows" },
			corrupt: corrupt("answers", (value) =>
				JSON.parse(JSON.stringify(value).replace('"0"', '"1"')),
			),
		},
	],
});

oracleProperty({
	id: "local-answers-refusals",
	owns: ["src/local/slice.ts#answerLocally"],
	// A shortcut (a cache, a check that skips work) changes no answer: its cost is the law here.
	work: { ratio: 1 },
	law: {
		statement:
			"answerLocally answers exactly when the tile groups by no field compared without case, every pick's field is in the slice, the slice's days cover the tile's, and every column it reads adds up by day to the digit (no float sum, no day past the operand bound).",
		authority:
			"docs/react.md, Answer tiles in the browser: a tile grouped by a field compared without case is the server's; a pick on a field a slice does not hold, or a range past its days, is answered by the server",
		limits: LIMITS,
	},
	histories: sharedHistories,
	model: (h) => ({ answered: asksOf(h).map((picks) => answerable(h, picks)), answers: [] }),
	driver: drive,
	check: (_h, trace, expected) => judge(refusals, "answered", trace, expected),
	calibrations: [
		{
			name: "an answer from a slice that does not hold the pick",
			law: refusals,
			history: { constructed: "a pick on a field the slice does not hold" },
			corrupt: corrupt("answered", (value) =>
				Array.isArray(value) ? value.map(() => true) : value,
			),
		},
	],
});
