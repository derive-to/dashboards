/**
 * This oracle owns `dispatch`'s promise to each read a batching provider is sent: every read
 * settles with what the host gives it asked alone, and the host is asked once per group, each
 * failed group's reads once more alone. It owns `src/engine/provider/dispatch.ts` and the
 * planning, checking and cutting in `src/engine/provider/combine.ts`.
 *
 * ```ts
 * dispatch([count by status, spend by status], { combines: true, one }) // → one call; each read its own columns
 * dispatch(reads, { combines: true, one }) // → the merged call fails: each read asked once alone
 * dispatch(reads, { combines: true, one, many }) // → one answerMany call; an Error slot fails that read alone
 * dispatch(reads, calls, { fallback: false }) // → the group's error, nobody asked again
 * dispatch(reads, calls) // → a timeout or an abort: the stop, nobody asked again
 * ```
 *
 * Why is a read whose own cells are fine asked again when the merged answer has a bad cell in
 * another read's measure? Because a member's answer is given only once every member's cells
 * read: one read must never be answered from an answer that failed another.
 *
 * Three parts make that necessary. The group: reads that share everything but their measures,
 * levels and labels go in one read, their measures' union in first-seen order, `m1..mn`, at most
 * 20; where the first measure orders the rows (a dimension and no order, or an order by it), it
 * belongs to the group too; a read with a cut dimension is always alone. The slot: with
 * `answerMany` every group is one entry of one call, and a lone read's entry is its own answer,
 * refused alone when it is an `Error` or does not read. The rerun: a merged group that fails in
 * any way asks each member alone once, unless the failure is a stop (a timeout, or the batch's
 * signal aborted) or fallback is off.
 *
 * The laws come from docs/custom-data-layer.md, "Your own query engine: several reads at once"
 * ("its measures once each, named m1..mn, with no labels"; "a level the read did not ask for is
 * not read, so answering more changes nothing"; "one read never fails for another's measure"; "a
 * read past its deadline, or a request that went away, is never asked again"). For
 * every list of reads, provider shape and fault, each read's outcome is the host's answer to it
 * alone, its own refusal, or (after a stop, or with fallback off) its group's failure: never
 * another read's cells, rows or error. And the host sees exactly one call per group (or one
 * `answerMany` call), a merged read carrying its members' measures once each, no labels and every
 * level any of them wants, plus one lone call for each read of a failed group, and none after a
 * stop. A broken first law shows a tile with another tile's numbers or error; a broken second
 * shows a host asked twice, asked for the wrong measures, or asked again after the request went
 * away.
 *
 * The host stand-in keeps the contract by construction: its rows depend on the read's groups and
 * order alone, and each cell on its measure's identity (member, filter, params), its row, level
 * and period, so a correct cut of a merged answer is exactly the answer alone. It orders rows as
 * the query says (the first measure, descending, by default), cuts them at `limit` and
 * `maxRows`, and refuses a merged read whose aliases are not `m1..mn` or whose order names no
 * column.
 * It answers by content: a read the caller asked behaves as that read's own fault says; any other
 * read (every asked measure carries a label, and a merged read has none) as the history's merged
 * fault says. The model predicts each read's cells by asking the same stand-in for that read
 * alone, and groups reads from the plan's own fields. The driver observes each read's settled
 * outcome and the host's calls as a sorted list, since the contract leaves their order open.
 */

import { differs, type Observation, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";
import { DATASET } from "../src/conformance/dataset";
import {
	type DispatchEntry,
	dispatch,
	type ProviderAnswer,
	type ProviderRead,
} from "../src/engine/index";
import type { WireQuery } from "../src/index";
import { shareOf } from "../src/query/formulas";
import { canonical } from "../src/value/canonical";

type Alone = "answers" | "throws" | "bad";
type Merged =
	| "answers"
	| "throws"
	| "not an object"
	| "no rows"
	| "rows not a list"
	| "short row"
	| "bad cell"
	| "bad total cell"
	| "no wanted level"
	| "no comparison"
	| "short comparison row"
	| "times out"
	| "aborted";
type Whole = "answers" | "throws" | "short" | "not a list" | "times out";
type Wants = { totals: boolean; whole: boolean; other: boolean };
type Spec = {
	base: number;
	measures: number[];
	loud: boolean;
	/** A calculation the read carries, which no order names. */
	calc: boolean;
	wants: Wants;
	alone: Alone;
};
type History = {
	reads: Spec[];
	combines: boolean;
	many: boolean;
	merged: Merged;
	whole: Whole;
	fallback: boolean;
	/** The host answers every level and a comparison, whatever a read asks for. */
	extra: boolean;
	/** The host's failures throw at once instead of rejecting. */
	sync: boolean;
	/** The caller stops waiting for the last read: its result has no handler of the caller's. */
	abandon: boolean;
};
type Outcome = { answered: unknown } | { failed: string };
type Expected = {
	outcomes: Outcome[];
	calls: string[];
	unhandled: number;
	entries: boolean;
	states: string[];
};

// ---- The world: bases (everything but measures, levels and labels) and a pool of measures ---

type Measure = WireQuery["measures"][number];
type Dimension = NonNullable<WireQuery["dimensions"]>[number];

const RANGE = { from: "2026-11-01T00:00:00Z", to: "2026-11-05T00:00:00Z" } as const;
const BEFORE = { from: "2026-10-28T00:00:00Z", to: "2026-11-01T00:00:00Z" } as const;
const status: Dimension = { id: "d1", member: "job.status" };
const kind: Dimension = { id: "d2", member: "job.kind" };
/** The bases with a comparison period, a row cap, and an order by the second measure. */
const COMPARED = 5;
const CAPPED = 7;
const ORDERED_LATER = 10;
/** A filter value the stand-in has no rows for: an answer with no groups. */
const NOTHING = "nothing";
const EMPTY = 18;

type Base = {
	query: Omit<WireQuery, "kind" | "source" | "measures">;
	read?: Partial<Pick<ProviderRead, "range" | "compare" | "maxRows">>;
};

/**
 * The bases: a plain breakdown; two dimensions ordered by one; an empty order; an order by the
 * first measure; no dimension; a day grain with a comparison; a cut; a row cap; a filter; the
 * plain breakdown with a label on its dimension, which is the same base to a host; an order by
 * the second measure; an order by a calculation; a ranked cut; a cut with Other; an order by the
 * first measure ascending; the two dimensions ordered by the other one, and the other way; and a
 * breakdown by the other dimension.
 */
const BASES: readonly Base[] = [
	{ query: { dimensions: [status] } },
	{
		query: {
			dimensions: [status, kind],
			order: [{ by: "d2", dir: "asc" }],
		},
	},
	{ query: { dimensions: [{ id: "d1", member: "job.kind" }], order: [] } },
	{ query: { dimensions: [status], order: [{ by: "m1", dir: "desc" }] } },
	{ query: {} },
	{
		query: {
			dimensions: [status],
			time: { dimension: "job.createdAt", grain: "day", range: RANGE, compare: "previous_period" },
		},
		read: { range: RANGE, compare: BEFORE },
	},
	{ query: { dimensions: [{ ...status, limit: 2 }] } },
	{ query: { dimensions: [status] }, read: { maxRows: 2 } },
	{
		query: {
			dimensions: [status],
			filters: { member: "job.kind", op: "equals", values: ["build"] },
		},
	},
	{ query: { dimensions: [{ ...status, label: "By status" }] } },
	{ query: { dimensions: [status], order: [{ by: "m2", dir: "desc" }] } },
	{
		query: {
			dimensions: [status],
			calc: [{ id: "c1", formula: shareOf("m1") }],
			order: [{ by: "c1", dir: "desc" }],
		},
	},
	{ query: { dimensions: [{ ...status, rankBy: { by: "m1", dir: "desc" } }] } },
	{ query: { dimensions: [{ ...status, other: true }] } },
	{ query: { dimensions: [status], order: [{ by: "m1", dir: "asc" }] } },
	{ query: { dimensions: [status, kind], order: [{ by: "d1", dir: "asc" }] } },
	{ query: { dimensions: [status, kind], order: [{ by: "d2", dir: "desc" }] } },
	{ query: { dimensions: [{ id: "d1", member: "job.kind" }] } },
	{
		query: {
			dimensions: [status],
			filters: { member: "job.kind", op: "equals", values: [NOTHING] },
		},
	},
	{ query: { dimensions: [status], limit: 2 } },
];

const baseOf = (i: number): Base => BASES[i] ?? { query: {} };
/** Whether a base's order names its second measure, so a read of it needs two. */
const ordersBySecond = (base: Base) => (base.query.order ?? []).some((entry) => entry.by === "m2");
/** Whether a read is never asked with another: a cut dimension, no measures or more than a query holds, or an order by a calculation. */
function apart(read: ProviderRead): boolean {
	const { measures, dimensions, order } = read.query;
	const cut = (dimensions ?? []).some(
		(d) => d.limit !== undefined || d.rankBy !== undefined || d.other !== undefined,
	);
	const named = new Set<string>([
		...measures.map((m) => m.id),
		...(dimensions ?? []).map((d) => d.id),
	]);
	const byCalc = (order ?? []).some((entry) => !named.has(entry.by));
	return cut || measures.length === 0 || measures.length > 20 || byCalc;
}

/** Measures by identity: plain ones, two with params, and twenty counts with filters of their own. */
const POOL: readonly Omit<Measure, "id">[] = [
	{ measure: "job.count" },
	{ measure: "job.spend" },
	{ measure: "job.durationP50" },
	{ measure: "job.count", params: { window: 1 } },
	{ measure: "job.count", params: { window: 2 } },
	...Array.from({ length: 20 }, (_, i) => ({
		measure: "job.count",
		filter: { member: "job.kind", op: "equals" as const, values: [`k${String(i + 1)}`] },
	})),
];
const identityOf = (m: Omit<Measure, "id" | "label">) =>
	canonical({ measure: m.measure, filter: m.filter ?? null, params: m.params ?? null });
const POOL_IDS = POOL.map((m) => identityOf(m));

const PRINCIPAL = {
	channel: "user" as const,
	viewer: { id: "u1", tenant: { org: "o1" }, roles: ["owner"] },
};
const CALENDAR = { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 };

/** A read as the library sends it: its base, its measures (each labelled), the levels it wants. */
function readOf(spec: Spec): ProviderRead {
	const base = baseOf(spec.base);
	const measures = spec.measures.map((p, i) => ({
		...POOL[p],
		id: `m${String(i + 1)}`,
		label: `measure ${String(p)}${spec.loud ? "!" : ""}`,
	}));
	const calc = [
		...(base.query.calc ?? []),
		...(spec.calc ? [{ id: "c9", formula: shareOf("m1") }] : []),
	];
	const query = {
		kind: "aggregate",
		source: "job",
		...base.query,
		measures,
		...(calc.length === 0 ? {} : { calc }),
		...(spec.wants.totals ? { total: true } : {}),
		// SAFETY: the aliases are `m{n}`, as a query's must be.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	} as WireQuery;
	return {
		source: "job",
		tenant: { org: "o1" },
		principal: PRINCIPAL,
		calendar: CALENDAR,
		query,
		lock: [],
		required: [],
		wants: spec.wants,
		maxRows: 5000,
		...base.read,
	};
}

/** A read without its measures, levels, order and labels: what reads must share to be one. */
function frameOf(read: ProviderRead): string {
	const { measures: _m, total: _t, order: _o, calc: _c, dimensions, ...rest } = read.query;
	const unlabelled = dimensions?.map(({ label: _l, ...d }) => d) ?? null;
	return canonical({ ...read, wants: null, query: { ...rest, dimensions: unlabelled } });
}
const FRAMES = BASES.map((_, base) =>
	frameOf(
		readOf({
			base,
			measures: [0, 0],
			loud: false,
			calc: false,
			wants: { totals: false, whole: false, other: false },
			alone: "answers",
		}),
	),
);
/** A read's frame, numbered by the first base that has it (`-1`: no base's). */
const frameNo = (read: ProviderRead) => FRAMES.indexOf(frameOf(read));

/** A query's order with each measure it names as what it reads (its place in the pool). */
function orderOf(query: WireQuery): unknown {
	if (query.order === undefined) return "absent";
	return query.order.map((entry) => {
		const m = query.measures.find((x) => x.id === entry.by);
		return m === undefined
			? { dimension: entry.by, dir: entry.dir }
			: { measure: POOL_IDS.indexOf(identityOf(m)), dir: entry.dir };
	});
}

// ---- The host stand-in --------------------------------------------------------------------

type Cell = string | number | bigint | null | { t: "int" | "decimal"; v: string };

/** A number from 0 to 96 for a cell: its measure's identity, its row, its level and period. */
function cellNumber(identity: string, row: string, where: string): number {
	let h = 7;
	for (const ch of `${identity}|${row}|${where}`) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 97;
	return h;
}

/**
 * A cell as a custom source writes it, in each form the contract allows: a count as a number,
 * a bigint or a typed cell; an exact sum as decimal text, a typed cell or no value (null); a
 * percentile as a number or null.
 */
function cellOf(m: Omit<Measure, "id">, row: string, where: string): Cell {
	const n = cellNumber(identityOf(m), row, where);
	// A count always has a value; a sum or a percentile may have none.
	if (n % 13 === 0 && m.measure !== "job.count") return null;
	if (m.measure === "job.durationP50") return n / 4;
	const typed = n % 5 === 0;
	if (m.measure === "job.spend")
		return typed ? { t: "decimal", v: `${String(n)}.25` } : `${String(n)}.25`;
	if (typed) return { t: "int", v: String(n) };
	return n % 7 === 0 ? BigInt(n) : n;
}

/** A cell's number, to order rows by: no value first. */
function numberOf(cell: Cell | undefined): number {
	if (cell === null || cell === undefined) return -1;
	return typeof cell === "object" ? Number(cell.v) : Number(cell);
}

/** Why the stand-in refuses a read: aliases not `m1..mn`, or an order naming no column. */
function malformed(query: WireQuery): string | undefined {
	if (query.measures.some((m, i) => m.id !== `m${String(i + 1)}`)) return "aliases";
	const ids = new Set<string>([
		...query.measures.map((m) => m.id),
		...(query.dimensions ?? []).map((d) => d.id),
		...(query.calc ?? []).map((c) => c.id),
	]);
	return (query.order ?? []).some((e) => !ids.has(e.by)) ? "order" : undefined;
}

type Row = { key: string[]; cells: Cell[] };

/** Rows in the query's order: each entry in turn (the first measure, descending, by default), then the keys. */
function ordered(query: WireQuery, rows: readonly Row[]): Row[] {
	const dims = query.dimensions ?? [];
	const order = query.order ?? (dims.length > 0 ? [{ by: "m1", dir: "desc" as const }] : []);
	const sortKey = (r: Row, by: string): number | string => {
		const m = query.measures.findIndex((x) => x.id === by);
		return m >= 0 ? numberOf(r.cells[m]) : (r.key[dims.findIndex((x) => x.id === by)] ?? "");
	};
	const cmp = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);
	return rows.toSorted((a, b) => {
		for (const entry of order) {
			const c = cmp(sortKey(a, entry.by), sortKey(b, entry.by));
			if (c !== 0) return entry.dir === "asc" ? c : -c;
		}
		return cmp(a.key.join("&"), b.key.join("&"));
	});
}

/** A query's groups in its order, cut at its dimension's limit: three per dimension's value. */
function groupRows(query: WireQuery, period: string): Row[] {
	const dims = query.dimensions ?? [];
	// The empty filter: a read with no groups.
	if (JSON.stringify(query.filters ?? null).includes(NOTHING)) return [];
	const keys =
		dims.length === 0 ? [[]] : [0, 1, 2].map((g) => dims.map((d) => `${d.member}=${String(g)}`));
	const rows = ordered(
		query,
		keys.map((key) => ({
			key,
			cells: query.measures.map((m) => cellOf(m, key.join("&"), `rows ${period}`)),
		})),
	);
	const cut = dims.find((d) => d.limit !== undefined)?.limit ?? rows.length;
	return rows.slice(0, Math.min(cut, query.limit ?? rows.length));
}

/** One period's levels, as the stand-in answers `read` in it, and whether its rows were cut at `maxRows`. */
function levels(read: ProviderRead, period: string, withOther: boolean) {
	const { query, wants } = read;
	const bucket = query.time?.grain === undefined ? [] : ["2026-11-01"];
	const limited = groupRows(query, period);
	const kept = limited.slice(0, read.maxRows);
	const line = (where: string) => query.measures.map((m) => cellOf(m, "all", `${where} ${period}`));
	return {
		levels: {
			rows: kept.map((r) => [...bucket, ...r.key, ...r.cells]),
			...(wants.totals ? { totals: [[...bucket, ...line("totals")]] } : {}),
			...(wants.whole ? { whole: [line("whole")] } : {}),
			...(withOther && wants.other ? { other: [[...bucket, ...line("other")]] } : {}),
		},
		cut: limited.length > kept.length,
	};
}

/**
 * The stand-in's answer to a read: its levels, and the comparison period's when it asks for one;
 * with `extra`, every level and a comparison, asked or not.
 */
function hostAnswer(asked: ProviderRead, extra: boolean): ProviderAnswer {
	const read = extra ? { ...asked, wants: { totals: true, whole: true, other: true } } : asked;
	const now = levels(read, "now", true);
	const before =
		read.compare === undefined && !extra ? undefined : levels(read, "before", extra).levels;
	return {
		...now.levels,
		...(before === undefined ? {} : { compare: before }),
		...(now.cut ? { truncated: true } : {}),
	};
}

// ---- The model ---------------------------------------------------------------------------

/** A group: its members, its measures' union, its first member's base, and whether the cap opened it. */
type Group = { members: number[]; union: number[]; lead: number; split: boolean };

/**
 * The groups, from the plan alone, as the docs state the relation ("Which reads are merged"):
 * with `combines`, reads that share a key (frame, order, and with no order the first measure)
 * go together in the order they come, cut into runs whose measures fit 20; a read never merged,
 * or a provider that does not combine, is a group of its own. Groups are listed by their first
 * read.
 */
function groupsOf(plan: History): Group[] {
	const keyed = plan.reads.map((r, i) => ({ r, i, key: plan.combines ? keyOf(r) : undefined }));
	const keys = [...new Set(keyed.map((x) => x.key).filter((k) => k !== undefined))];
	const runs = keys.flatMap((key) => runsOf(keyed.filter((x) => x.key === key)));
	const apartGroups = keyed
		.filter((x) => x.key === undefined)
		.map(({ r, i }) => ({
			members: [i],
			union: [...new Set(r.measures)],
			lead: r.base,
			split: false,
		}));
	return [...runs, ...apartGroups].toSorted((a, b) => (a.members[0] ?? 0) - (b.members[0] ?? 0));
}

/** One key's reads, in order, cut where the next read's measures would take the run past 20. */
function runsOf(reads: readonly { r: Spec; i: number }[]): Group[] {
	const runs: Group[] = [];
	for (const { r, i } of reads) {
		const last = runs.at(-1);
		const union = last === undefined ? [] : [...last.union];
		for (const m of r.measures) if (!union.includes(m)) union.push(m);
		if (last !== undefined && union.length <= 20) {
			last.members.push(i);
			last.union = union;
		} else
			runs.push({
				members: [i],
				union: [...new Set(r.measures)],
				lead: r.base,
				split: last !== undefined,
			});
	}
	return runs;
}

/** What a read shares with those it may be asked with, or nothing when it is never asked with another. */
function keyOf(r: Spec): string | undefined {
	const asked = readOf(r);
	if (apart(asked)) return undefined;
	const { query } = asked;
	const first =
		query.order === undefined && (query.dimensions?.length ?? 0) > 0 ? r.measures[0] : undefined;
	return canonical({ frame: frameNo(asked), order: orderOf(query), first: first ?? null });
}

const merged = (g: Group) => g.members.length > 1;

/** The union's wants: every level any member wants. */
function wantsOf(plan: History, g: Group): Wants {
	const all = g.members.map((i) => plan.reads[i]?.wants);
	return {
		totals: all.some((w) => w?.totals === true),
		whole: all.some((w) => w?.whole === true),
		other: all.some((w) => w?.other === true),
	};
}

/**
 * How the host names a merged read: its frame, its order by what each entry names, its
 * measures, its levels, its total, and whether it carries any label.
 */
type UnionName = {
	frame: number;
	order: unknown;
	measures: readonly number[];
	wants: Wants;
	total: boolean;
	labelled: boolean;
	calc: boolean;
};
const unionName = (name: UnionName) => `union ${canonical(name)}`;

const readName = (k: number) => `read ${String(k)}`;
const failedBy = (name: string) => `host failed ${name}`;

/** The first asked read with the same content: the host answers a read by what it is. */
function askedAs(plan: History, i: number): number {
	const spec = plan.reads[i];
	if (spec === undefined) return i;
	const content = canonical(readOf(spec));
	return plan.reads.findIndex((r) => canonical(readOf(r)) === content);
}

/** A read asked alone through its attempt: the host's answer, its error, or its bad value as given. */
function alone(plan: History, i: number): Outcome {
	const spec = plan.reads[i];
	const k = askedAs(plan, i);
	const how = plan.reads[k]?.alone ?? "answers";
	if (spec === undefined) return { failed: "no read" };
	if (how === "throws") return { failed: failedBy(readName(k)) };
	if (how === "bad") return { failed: "code ANSWER_INVALID" };
	return { answered: hostAnswer(readOf(spec), false) };
}

type Failure = { label: string; stop: boolean };
const invalidAnswer: Failure = { label: "code ANSWER_INVALID", stop: false };

const compared = (_plan: History, g: Group) =>
	baseOf(g.lead).read?.compare === undefined ? null : invalidAnswer;

/** Why a merged group's call or slot fails under each merged fault, or nothing when it answers. */
const GROUP_FAILURE: Readonly<Record<Merged, (plan: History, g: Group) => Failure | null>> = {
	answers: () => null,
	throws: () => ({ label: failedBy("merged"), stop: false }),
	"times out": () => ({ label: "code QUERY_TIMEOUT", stop: true }),
	aborted: () => ({ label: "aborted", stop: true }),
	"no wanted level": (plan, g) => {
		const wants = wantsOf(plan, g);
		return wants.totals || wants.whole || wants.other ? invalidAnswer : null;
	},
	"no comparison": compared,
	"short comparison row": compared,
	"not an object": () => invalidAnswer,
	"no rows": () => invalidAnswer,
	"rows not a list": () => invalidAnswer,
	// An answer with no rows has no row to be short or to hold a bad cell.
	"short row": (_plan, g) => (g.lead === EMPTY ? null : invalidAnswer),
	"bad cell": (_plan, g) => (g.lead === EMPTY ? null : invalidAnswer),
	// The bad cell is the last measure's total: only a read that wants totals and has it reads it.
	"bad total cell": (plan, g) =>
		g.members.some((i) => {
			const r = plan.reads[i];
			return r?.wants.totals === true && r.measures.includes(g.union.at(-1) ?? -1);
		})
			? invalidAnswer
			: null,
};

/** One history's expectation as it is built: each read's outcome, the host's calls, the states. */
type Run = {
	plan: History;
	outcomes: Outcome[];
	calls: string[];
	states: Set<string>;
	/** The batch's signal aborted by the host before any failure is judged. */
	aborted: boolean;
};

/** A failed group's read: its group's failure after a stop or with fallback off, else asked alone. */
function fail(run: Run, i: number, failure: Failure) {
	if (!run.plan.fallback || failure.stop || run.aborted) {
		run.outcomes[i] = { failed: failure.label };
		run.states.add(run.plan.fallback ? "a stop is not asked again" : "fallback off");
		return;
	}
	run.calls.push(`alone ${String(i)}`);
	run.outcomes[i] = alone(run.plan, i);
	run.states.add("a failed group's read asked alone");
}

/** A read's own answer: the levels it asked for and no other, however much the host gave. */
function own(run: Run, i: number) {
	const spec = run.plan.reads[i];
	if (spec !== undefined) run.outcomes[i] = { answered: hostAnswer(readOf(spec), false) };
}

/** How the host names a group's read: an asked read by its place, a merged one as a union. */
function groupName(plan: History, g: Group): string {
	const lead = plan.reads[g.members[0] ?? 0];
	if (!merged(g) || lead === undefined) return readName(askedAs(plan, g.members[0] ?? 0));
	const asked = readOf(lead);
	const wants = wantsOf(plan, g);
	// The union keeps its first member's frame and order, naming the same measures.
	return unionName({
		frame: frameNo(asked),
		order: orderOf(asked.query),
		measures: g.union,
		wants,
		total: wants.totals,
		labelled: false,
		calc: false,
	});
}

/** A lone read: its own attempt, or (with answerMany) its own slot, checked and never asked again. */
function lone(run: Run, only: number) {
	if (run.plan.many) {
		slot(run, only);
		return;
	}
	run.calls.push(`alone ${String(only)}`);
	run.outcomes[only] = alone(run.plan, only);
}

/** A lone read's own slot of an answerMany call: its answer, or its own refusal. */
function slot(run: Run, only: number) {
	const k = askedAs(run.plan, only);
	const how = run.plan.reads[k]?.alone ?? "answers";
	if (how === "answers") {
		own(run, only);
		return;
	}
	run.outcomes[only] = { failed: how === "throws" ? failedBy(readName(k)) : "code ANSWER_INVALID" };
	run.states.add("a lone slot fails alone");
}

/** The state a merged group enters by the base of its first read. */
const LEAD_STATES = new Map<number, string>([
	[COMPARED, "a merged comparison"],
	[CAPPED, "a merged read cut at maxRows"],
	[ORDERED_LATER, "a merged read ordered by a later measure"],
]);

/** A merged group: one call (unless answerMany carried it), then each member's own answer or its rerun. */
function together(run: Run, g: Group) {
	const { plan, states } = run;
	states.add("a merged group");
	const wants = canonical(wantsOf(plan, g));
	if (g.members.some((i) => canonical(plan.reads[i]?.wants) !== wants))
		states.add("a member wants fewer levels than its group");
	const named = LEAD_STATES.get(g.lead);
	if (named !== undefined) states.add(named);
	if (!plan.many) run.calls.push(`one ${groupName(plan, g)}`);
	const failure = GROUP_FAILURE[plan.merged](plan, g);
	if (failure !== null) {
		for (const i of g.members) fail(run, i, failure);
		return;
	}
	if (plan.extra) states.add("a host answers more than asked");
	for (const i of g.members) own(run, i);
}

/** Why a whole answerMany call failed, or nothing when it answered. */
const WHOLE_FAILURE: Readonly<Record<Whole, Failure | null>> = {
	answers: null,
	throws: { label: failedBy("many"), stop: false },
	"times out": { label: "code QUERY_TIMEOUT", stop: true },
	short: { label: "library error", stop: false },
	"not a list": { label: "library error", stop: false },
};

/** A run's start: whether a merged read's abort stops the batch, and the states the plan enters. */
function started(plan: History, groups: readonly Group[]): Run {
	// The batch's signal is aborted once the host answers a merged read with an abort, before any
	// failure is judged; an answerMany call that throws or times out answers no read.
	const answersSlots = !plan.many || (plan.whole !== "throws" && plan.whole !== "times out");
	const run: Run = {
		plan,
		outcomes: plan.reads.map(() => ({ failed: "never settled" })),
		calls: [],
		states: new Set(),
		aborted: answersSlots && plan.merged === "aborted" && groups.some((g) => merged(g)),
	};
	if (plan.combines && plan.reads.some((r) => apart(readOf(r))))
		run.states.add("a read never asked with another");
	if (groups.some((g) => g.split)) run.states.add("a group split at 20 measures");
	if (plan.many)
		run.calls.push(
			`many ${groups
				.map((g) => groupName(plan, g))
				.toSorted()
				.join(" | ")}`,
		);
	return run;
}

function model(plan: History): Expected {
	const groups = groupsOf(plan);
	// No reads, no call.
	if (groups.length === 0)
		return { outcomes: [], calls: [], unhandled: 0, entries: true, states: ["no reads"] };
	const run = started(plan, groups);
	const whole = plan.many ? WHOLE_FAILURE[plan.whole] : null;
	if (whole === null)
		for (const g of groups) {
			const [only] = g.members;
			if (merged(g) || only === undefined) together(run, g);
			else lone(run, only);
		}
	else {
		run.states.add("the whole answerMany call failed");
		for (const i of plan.reads.keys()) fail(run, i, whole);
	}
	// The read the caller stopped waiting for is not observed; no rejection may go unhandled.
	const outcomes = plan.abandon
		? run.outcomes.map((o, i) => (i === plan.reads.length - 1 ? { failed: "abandoned" } : o))
		: run.outcomes;
	if (plan.abandon) run.states.add("a read nobody waits for");
	return {
		outcomes,
		calls: run.calls.toSorted(),
		unhandled: 0,
		entries: true,
		states: [...run.states],
	};
}

// ---- The driver --------------------------------------------------------------------------

type Observe = (checkpoint: string, value: unknown) => void;
const timeout = () => Object.assign(new Error("timed out"), { code: "QUERY_TIMEOUT" });

/** An outcome's error as the model names it: its code, the host's own message, or the library's. */
function label(error: unknown, made: ReadonlySet<unknown>): string {
	if (
		typeof error === "object" &&
		error !== null &&
		"code" in error &&
		typeof error.code === "string"
	)
		return `code ${error.code}`;
	if (made.has(error) && error instanceof Error) return error.message;
	return "library error";
}

/** The first row of `rows`, changed, with the rest as they were. */
function firstRow(rows: ProviderAnswer["rows"], change: (row: readonly unknown[]) => unknown[]) {
	const [first, ...rest] = rows;
	return first === undefined ? [] : [change(first), ...rest];
}

/** The first level `wants` asks for besides the rows, gone. */
function withoutWanted(answer: ProviderAnswer, wants: Wants): unknown {
	const name = (["totals", "whole", "other"] as const).find((level) => wants[level]);
	return name === undefined ? answer : { ...answer, [name]: undefined };
}

/** What a merged answer turns into under each fault of its shape or cells. */
const BROKEN: Readonly<Record<Merged, (answer: ProviderAnswer, wants: Wants) => unknown>> = {
	answers: (answer) => answer,
	throws: (answer) => answer,
	"times out": (answer) => answer,
	aborted: (answer) => answer,
	"not an object": () => null,
	"no rows": (answer) => ({ ...answer, rows: undefined }),
	"rows not a list": (answer) => ({ ...answer, rows: 7 }),
	"short row": (answer) => ({ ...answer, rows: firstRow(answer.rows, (row) => row.slice(0, -1)) }),
	"bad cell": (answer) => ({
		...answer,
		rows: firstRow(answer.rows, (row) => [...row.slice(0, -1), { not: "a cell" }]),
	}),
	"bad total cell": (answer) =>
		answer.totals === undefined
			? answer
			: {
					...answer,
					totals: firstRow(answer.totals, (row) => [...row.slice(0, -1), { not: "a cell" }]),
				},
	"no wanted level": withoutWanted,
	"short comparison row": (answer) =>
		answer.compare === undefined
			? answer
			: {
					...answer,
					compare: {
						...answer.compare,
						rows: firstRow(answer.compare.rows, (row) => row.slice(0, -1)),
					},
				},
	"no comparison": (answer) => ({ ...answer, compare: undefined }),
};

/**
 * Lets a read nobody waits for settle, and Node report a rejection nobody handled, without
 * handling it here: the stand-in host settles every call within a few turns.
 */
async function lettingNodeReport() {
	for (let i = 0; i < 3; i++)
		// oxlint-disable-next-line no-await-in-loop -- one turn of the event loop after another
		await new Promise<void>((resolve) => {
			setImmediate(resolve);
		});
}

/** Runs one history; a production error is an observation, which the laws reject. */
async function drive(plan: History, observe: Observe) {
	const unhandled: unknown[] = [];
	const onUnhandled = (reason: unknown) => {
		unhandled.push(reason);
	};
	process.on("unhandledRejection", onUnhandled);
	try {
		await send(plan, observe);
	} catch (error) {
		observe("driver error", error instanceof Error ? error.message : String(error));
	} finally {
		process.off("unhandledRejection", onUnhandled);
	}
	observe("unhandled", unhandled.length);
}

async function send(plan: History, observe: Observe) {
	const stop = new AbortController();
	const made = new Set<unknown>();
	const calls: string[] = [];
	const asked = new Map(plan.reads.map((r, k) => [canonical(readOf(r)), k] as const).toReversed());
	const host = <T>(error: T): T => {
		made.add(error);
		return error;
	};
	// How the host names a read it is sent: an asked read by its place, any other as a union.
	const nameOf = (read: ProviderRead) => {
		const k = asked.get(canonical(read));
		if (k !== undefined) return readName(k);
		const { measures, dimensions } = read.query;
		return unionName({
			frame: frameNo(read),
			order: orderOf(read.query),
			measures: measures.map((m) => POOL_IDS.indexOf(identityOf(m))),
			wants: read.wants,
			total: read.query.total === true,
			labelled:
				measures.some((m) => m.label !== undefined) ||
				(dimensions ?? []).some((d) => d.label !== undefined),
			calc: read.query.calc !== undefined,
		});
	};
	// An asked read, as its own fault says.
	const aloneAnswer = (read: ProviderRead, k: number): unknown => {
		const how = plan.reads[k]?.alone ?? "answers";
		if (how === "throws") return host(new Error(failedBy(readName(k))));
		return how === "bad" ? { rows: "not rows" } : hostAnswer(read, plan.extra);
	};
	// The host answers by content: an asked read as its own fault says, any other as the merged fault.
	const answerTo = (read: ProviderRead): unknown => {
		const k = asked.get(canonical(read));
		if (k !== undefined) return aloneAnswer(read, k);
		const how = plan.merged;
		if (how === "throws") return host(new Error(failedBy("merged")));
		if (how === "times out") return host(timeout());
		if (how === "aborted") {
			const reason = host(new Error("aborted"));
			stop.abort(reason);
			return reason;
		}
		// A merged read is the library's to write: the stand-in refuses one that is malformed.
		const bad = malformed(read.query);
		if (bad !== undefined) return host(new Error(failedBy(`a read with bad ${bad}`)));
		return BROKEN[how](hostAnswer(read, plan.extra), read.wants);
	};
	// A failure rejects, or with `sync` throws before any promise.
	const settle = (got: unknown) => {
		if (got instanceof Error && plan.sync) throw got;
		// SAFETY: the stand-in's answer, broken on purpose under a fault.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return got instanceof Error ? Promise.reject(got) : Promise.resolve(got as ProviderAnswer);
	};
	const entries: DispatchEntry[] = plan.reads.map((spec, i) => ({
		read: readOf(spec),
		model: DATASET.model,
		attempt: () => {
			calls.push(`alone ${String(i)}`);
			return settle(answerTo(readOf(spec)));
		},
	}));
	const results = dispatch(
		entries,
		{
			combines: plan.combines,
			one: (read) => {
				calls.push(`one ${nameOf(read)}`);
				return settle(answerTo(read));
			},
			...(plan.many
				? {
						many: (reads: readonly ProviderRead[]) => {
							calls.push(
								`many ${reads
									.map((read) => nameOf(read))
									.toSorted()
									.join(" | ")}`,
							);
							if (plan.whole === "throws")
								return settle(host(new Error(failedBy("many")))).then(() => []);
							if (plan.whole === "times out") return settle(host(timeout())).then(() => []);
							// SAFETY: the stand-in's slots, broken on purpose under a fault.
							// oxlint-disable-next-line typescript/no-unsafe-type-assertion
							const slots = reads.map((read) => answerTo(read)) as (ProviderAnswer | Error)[];
							if (plan.whole === "not a list")
								// oxlint-disable-next-line typescript/no-unsafe-type-assertion
								return Promise.resolve({ length: slots.length } as unknown as ProviderAnswer[]);
							return Promise.resolve(plan.whole === "short" ? slots.slice(1) : slots);
						},
					}
				: {}),
		},
		{ signal: stop.signal, fallback: plan.fallback },
	);
	// The last read's result is left alone when the caller stops waiting for it.
	// Each result comes with the entry it answers, in order.
	observe(
		"entries",
		results.every((d, i) => d.entry === entries[i]) && results.length === entries.length,
	);
	const watched = plan.abandon ? results.slice(0, -1) : results;
	const outcomes = await Promise.all(
		watched.map(({ result }) =>
			result.then(
				(answered): Outcome => ({ answered }),
				(error: unknown): Outcome => ({ failed: label(error, made) }),
			),
		),
	);
	await lettingNodeReport();
	observe(
		"outcomes",
		plan.abandon && results.length > 0 ? [...outcomes, { failed: "abandoned" }] : outcomes,
	);
	observe("calls", calls.toSorted());
}

// ---- The histories -----------------------------------------------------------------------

const spec = fc.record({
	// Mostly the plain breakdown (bare or labelled) or no dimension, so random reads meet.
	base: fc.oneof(
		{ arbitrary: fc.constantFrom(0, 9, 4), weight: 3 },
		{ arbitrary: fc.integer({ min: 0, max: BASES.length - 1 }), weight: 2 },
	),
	// Mostly a few common measures (a measure twice now and then), so reads share the one that
	// orders their rows; sometimes many, past the cap.
	measures: fc.oneof(
		{
			arbitrary: fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 1, maxLength: 3 }),
			weight: 3,
		},
		{
			arbitrary: fc.uniqueArray(fc.integer({ min: 0, max: POOL.length - 1 }), {
				minLength: 1,
				maxLength: 14,
			}),
			weight: 1,
		},
		// No measures, and as many as a query holds or one more: the last never asked with another.
		{
			arbitrary: fc.array(fc.integer({ min: 0, max: 0 }), { minLength: 0, maxLength: 0 }),
			weight: 1,
		},
		{
			arbitrary: fc.uniqueArray(fc.integer({ min: 0, max: POOL.length - 1 }), {
				minLength: 20,
				maxLength: 21,
			}),
			weight: 1,
		},
	),
	loud: fc.boolean(),
	calc: fc.boolean(),
	wants: fc.record({ totals: fc.boolean(), whole: fc.boolean(), other: fc.boolean() }),
	alone: fc.oneof(
		{ arbitrary: fc.constant<Alone>("answers"), weight: 4 },
		{ arbitrary: fc.constantFrom<Alone>("throws", "bad"), weight: 1 },
	),
});
const histories = fc.record({
	// Mostly two or more reads, so they can meet; now and then none.
	reads: fc.oneof(
		{ arbitrary: fc.array(spec, { minLength: 2, maxLength: 6 }), weight: 9 },
		{ arbitrary: fc.array(spec, { minLength: 0, maxLength: 1 }), weight: 1 },
	),
	combines: fc.boolean(),
	many: fc.boolean(),
	merged: fc.oneof(
		{ arbitrary: fc.constant<Merged>("answers"), weight: 6 },
		{
			arbitrary: fc.constantFrom<Merged>(
				"answers",
				"throws",
				"not an object",
				"no rows",
				"rows not a list",
				"short row",
				"bad cell",
				"bad total cell",
				"no wanted level",
				"no comparison",
				"short comparison row",
				"times out",
				"aborted",
			),
			weight: 4,
		},
	),
	whole: fc.oneof(
		{ arbitrary: fc.constant<Whole>("answers"), weight: 6 },
		{ arbitrary: fc.constantFrom<Whole>("throws", "short", "not a list", "times out"), weight: 2 },
	),
	fallback: fc.boolean(),
	extra: fc.boolean(),
	sync: fc.boolean(),
	abandon: fc.boolean(),
});

/** A plan: a read ordered by its second measure has one (its first again, when it has none). */
const resolve = (history: History): History => ({
	...history,
	reads: history.reads.map((r) =>
		ordersBySecond(baseOf(r.base)) && r.measures.length < 2
			? { ...r, measures: [...r.measures, ...r.measures] }
			: r,
	),
});

const none: Wants = { totals: false, whole: false, other: false };
const read = (base: number, measures: number[], more: Partial<Spec> = {}): Spec => ({
	base,
	measures,
	loud: false,
	calc: false,
	wants: none,
	alone: "answers",
	...more,
});
/**
 * Two reads by status whose union is neither: one with totals and a calculation, one loud with a
 * labelled dimension.
 */
const pair = [
	read(0, [0, 1], { wants: { ...none, totals: true }, calc: true }),
	read(9, [0, 2], { loud: true }),
];
/**
 * A history that merges reads: the generated one's host shape, fallback, extra levels, sync
 * throws and abandoned read kept, its reads and faults set as the state needs.
 */
const merging = (h: History, more: Partial<History>): History => ({
	...h,
	reads: pair,
	combines: true,
	merged: "answers",
	whole: "answers",
	...more,
});
const wide = (from: number) => Array.from({ length: 12 }, (_, i) => from + i);

const STATES = [
	"a merged group",
	"a failed group's read asked alone",
	"a stop is not asked again",
	"fallback off",
	"a lone slot fails alone",
	"the whole answerMany call failed",
	"no reads",
	"a group split at 20 measures",
	"a read never asked with another",
	"a member wants fewer levels than its group",
	"a merged comparison",
	"a merged read cut at maxRows",
	"a merged read ordered by a later measure",
	"a host answers more than asked",
	"a read nobody waits for",
];

const constructed = [
	{
		name: "a merged call that answers",
		enters: ["a merged group", "a member wants fewer levels than its group"],
		build: (h: History): History => merging(h, {}),
	},
	{
		name: "a later member wants more levels than the first",
		enters: ["a merged group", "a member wants fewer levels than its group"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(0, [0, 1]),
					read(0, [0, 2], { wants: { totals: true, whole: true, other: true } }),
				],
			}),
	},
	{
		name: "a merged call with a bad cell",
		enters: ["a merged group", "a failed group's read asked alone"],
		build: (h: History): History => merging(h, { fallback: true, merged: "bad cell" }),
	},
	{
		name: "a merged call that times out",
		enters: ["a merged group", "a stop is not asked again"],
		build: (h: History): History => merging(h, { fallback: true, merged: "times out" }),
	},
	{
		name: "a merged slot that aborts the batch",
		enters: ["a merged group", "a stop is not asked again"],
		build: (h: History): History =>
			merging(h, {
				fallback: true,
				reads: [...pair, read(4, [1]), read(4, [2])],
				many: true,
				merged: "aborted",
			}),
	},
	{
		name: "a merged answer of the wrong shape with fallback off",
		enters: ["a merged group", "fallback off"],
		build: (h: History): History => merging(h, { merged: "short row", fallback: false }),
	},
	{
		name: "answerMany with a lone slot that fails",
		enters: ["a merged group", "a lone slot fails alone"],
		build: (h: History): History =>
			merging(h, {
				abandon: false,
				reads: [...pair, read(1, [1], { alone: "throws" }), read(2, [0], { alone: "bad" })],
				many: true,
				merged: "throws",
			}),
	},
	{
		name: "an answerMany call that fails whole",
		enters: ["the whole answerMany call failed", "a failed group's read asked alone"],
		build: (h: History): History =>
			merging(h, { fallback: true, reads: [...pair, read(1, [2])], many: true, whole: "short" }),
	},
	{
		name: "an answerMany call that gives no list",
		enters: ["the whole answerMany call failed", "a failed group's read asked alone"],
		build: (h: History): History =>
			merging(h, {
				fallback: true,
				reads: [read(1, [2]), ...pair],
				many: true,
				whole: "not a list",
			}),
	},
	{
		name: "no reads",
		enters: ["no reads"],
		build: (h: History): History => ({ ...h, reads: [], many: true }),
	},
	{
		name: "reads past 20 measures",
		enters: ["a merged group", "a group split at 20 measures"],
		build: (h: History): History =>
			merging(h, { reads: [read(4, wide(0)), read(4, wide(12)), read(4, [0, 24])] }),
	},
	{
		name: "a cut read beside its siblings",
		enters: ["a read never asked with another", "a merged group"],
		build: (h: History): History =>
			merging(h, {
				reads: [read(6, [0]), read(6, [0, 1]), read(11, [1]), read(11, [1, 2]), ...pair],
			}),
	},
	{
		name: "ranked and Other cuts beside their siblings",
		enters: ["a read never asked with another"],
		build: (h: History): History =>
			merging(h, { reads: [read(12, [1]), read(12, [1, 0]), read(13, [2]), read(13, [2, 1])] }),
	},
	{
		name: "reads with no measures and with more than a query holds",
		enters: ["a read never asked with another", "a merged group"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(4, []),
					read(4, []),
					read(4, wide(0).concat(wide(12).slice(0, 9))),
					read(4, [0, 1]),
					read(4, [2]),
				],
			}),
	},
	{
		name: "reads that differ in one part of the key",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(0, [0]),
					read(CAPPED, [0, 1]),
					read(8, [0, 2]),
					read(17, [0, 3]),
					read(0, [0, 4]),
				],
			}),
	},
	{
		name: "two dimensions ordered by one or the other, either way",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, { reads: [read(1, [0]), read(15, [1]), read(16, [2]), read(1, [3])] }),
	},
	{
		name: "a read of as many measures as a query holds",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, { reads: [read(4, wide(0).concat(wide(12).slice(0, 8))), read(4, [0])] }),
	},
	{
		name: "one first measure, ascending and descending",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, { reads: [read(3, [1, 0]), read(3, [1, 2]), read(14, [1, 3]), read(14, [1])] }),
	},
	{
		name: "merged reads with a comparison that lacks it",
		enters: ["a merged group", "a merged comparison", "a failed group's read asked alone"],
		build: (h: History): History =>
			merging(h, {
				fallback: true,
				reads: [
					read(COMPARED, [0], { wants: { totals: true, whole: true, other: false } }),
					read(COMPARED, [0, 3]),
				],
				merged: "no comparison",
			}),
	},
	...(
		[
			["not an object", 0],
			["no rows", 0],
			["rows not a list", 0],
			["bad cell", 0],
			["no wanted level", 0],
			["no comparison", COMPARED],
			["short comparison row", COMPARED],
		] as const
	).map(([fault, base]) => ({
		name: `a merged answer with ${fault} and fallback off`,
		enters: ["a merged group", "fallback off"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(base, [0, 1], { wants: { totals: true, whole: true, other: true } }),
					read(base, [0, 2]),
				],
				merged: fault,
				fallback: false,
			}),
	})),
	{
		name: "a merged comparison that answers",
		enters: ["a merged group", "a merged comparison", "a member wants fewer levels than its group"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(COMPARED, [0], { wants: { totals: true, whole: true, other: true } }),
					read(COMPARED, [0, 3]),
				],
			}),
	},
	{
		name: "a merged read cut at maxRows",
		enters: ["a merged group", "a merged read cut at maxRows"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(CAPPED, [1, 0], { wants: { totals: false, whole: true, other: false } }),
					read(CAPPED, [1, 2]),
				],
			}),
	},
	{
		name: "a union of exactly 20 measures",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, { reads: [read(4, wide(0)), read(4, wide(12).slice(0, 8))] }),
	},
	{
		name: "reads that overlap near the cap",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, { reads: [read(4, wide(0)), read(4, [...wide(0), 12])] }),
	},
	{
		name: "a host that answers more than it was asked",
		enters: ["a merged group", "a merged comparison", "a host answers more than asked"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(COMPARED, [0], { wants: { totals: false, whole: false, other: true } }),
					read(COMPARED, [0, 3]),
					...pair,
				],
				extra: true,
			}),
	},
	{
		name: "an order by the second measure, with a measure twice",
		enters: ["a merged group", "a merged read ordered by a later measure"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(ORDERED_LATER, [2, 2]),
					read(ORDERED_LATER, [0, 2]),
					read(ORDERED_LATER, [3, 2, 1]),
				],
			}),
	},
	{
		name: "reads ordered by different measures",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(3, [1, 0]),
					read(3, [2, 0]),
					read(ORDERED_LATER, [0, 1]),
					read(ORDERED_LATER, [3, 2]),
					read(ORDERED_LATER, [4, 1]),
				],
			}),
	},
	{
		name: "a host that throws at once",
		enters: ["a merged group", "a failed group's read asked alone"],
		build: (h: History): History =>
			merging(h, {
				reads: [...pair, read(4, [1], { alone: "throws" })],
				merged: "throws",
				fallback: true,
				sync: true,
			}),
	},
	{
		name: "a read nobody waits for, which fails",
		enters: ["a read nobody waits for"],
		build: (h: History): History => ({
			...h,
			reads: [read(4, [0]), read(1, [2], { alone: "throws" })],
			combines: false,
			abandon: true,
		}),
	},
	{
		name: "merged reads with no rows, and a bad total",
		enters: ["a merged group"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(EMPTY, [0, 1], { wants: { totals: true, whole: false, other: false } }),
					read(EMPTY, [0, 2]),
				],
				merged: "bad total cell",
			}),
	},
	{
		name: "a bad total that a read reads",
		enters: ["a merged group", "a failed group's read asked alone"],
		build: (h: History): History =>
			merging(h, {
				reads: [
					read(0, [0, 1]),
					read(0, [0, 2], { wants: { totals: true, whole: false, other: false } }),
				],
				merged: "bad total cell",
				fallback: true,
			}),
	},
	{
		name: "merged reads cut at the query's limit",
		enters: ["a merged group"],
		build: (h: History): History => merging(h, { reads: [read(19, [3, 1]), read(19, [3, 0, 2])] }),
	},
];

function judge(
	law: string,
	checkpoints: readonly string[],
	trace: readonly Observation[],
	expected: Expected,
) {
	const actual = new Map(trace.map(({ checkpoint, value }) => [checkpoint, value]));
	const owed: Record<string, unknown> = {
		outcomes: expected.outcomes,
		calls: expected.calls,
		unhandled: expected.unhandled,
		entries: expected.entries,
	};
	for (const checkpoint of checkpoints) {
		const difference = differs(checkpoint, law, actual.get(checkpoint), owed[checkpoint]);
		if (difference !== undefined) return difference;
	}
	return differs("driver error", law, actual.get("driver error") ?? null, null) ?? pass;
}

const byText = (a: unknown, b: unknown) => String(a).localeCompare(String(b));

function corrupt(checkpoint: string, change: (value: unknown) => unknown) {
	return (trace: readonly Observation[]) =>
		trace.map((entry) =>
			entry.checkpoint === checkpoint ? { ...entry, value: change(entry.value) } : entry,
		);
}

/** Found by this oracle: an exact sum's column read an object as no value. */
const BAD_CELL: History = {
	reads: [read(1, [0]), read(1, [1])],
	combines: true,
	many: false,
	merged: "bad cell",
	whole: "answers",
	fallback: true,
	extra: false,
	sync: false,
	abandon: false,
};

/** What both laws leave out. */
const LIMITS =
	"One source and viewer and the bases above; calculations only as reads carry them, never answered; no NaN text cells. The stand-in's cells depend on their measure alone, as the contract asks: a host that breaks that is checkProvider's to catch.";

const seed = 20261209;
const ownOutcome = "each read its own outcome";
const oneCall = "one call per group, one rerun per failed read";

const shared = {
	histories: {
		arbitrary: histories,
		fixedSeeds: [seed],
		runs: 100,
		bases: 3,
		states: STATES,
		constructed,
		fixed: [
			{
				// Found by this oracle: an exact sum's column read an object as no value, so a bad
				// cell from the host reached a tile instead of failing its group.
				name: "a bad cell in an exact sum's column",
				history: BAD_CELL,
			},
		],
	},
	resolve,
	model: (plan: History) => model(plan),
	reached: (_plan: History, _trace: readonly Observation[], expected: Expected) => expected.states,
	driver: drive,
};

oracleProperty<History, Expected>({
	id: "dispatch-own-outcome",
	owns: [
		"src/engine/provider/dispatch.ts",
		"src/engine/provider/combine.ts#planReads",
		"src/engine/provider/combine.ts#memberAnswer",
		"src/engine/provider/combine.ts#checkCombined",
	],
	law: {
		statement:
			"For every list of reads, provider shape and fault, each read settles with the host's answer to it alone, with the levels it asked for and no other, its own refusal, or (after a stop, or with fallback off) its group's failure; never another read's cells, rows or error; and no result's rejection goes unhandled, also of a read nobody waits for.",
		authority:
			"docs/custom-data-layer.md, Your own query engine: several reads at once (combines, answerMany, When something fails)",
		limits: `${LIMITS} That a read's answer never waits for another's rerun is provider-dispatch.test.ts's to check: this oracle awaits every read together.`,
	},
	...shared,
	check: (_plan, trace, expected) =>
		judge(ownOutcome, ["entries", "outcomes", "unhandled"], trace, expected),
	calibrations: [
		{
			name: "a member given its mate's cells",
			law: ownOutcome,
			history: { constructed: "a merged call that answers" },
			corrupt: corrupt("outcomes", (value) => (Array.isArray(value) ? value.toReversed() : value)),
		},
		{
			name: "a member given its group's error after a rerun",
			law: ownOutcome,
			history: { constructed: "a merged call with a bad cell" },
			corrupt: corrupt("outcomes", (value) =>
				Array.isArray(value) ? value.map(() => ({ failed: "code ANSWER_INVALID" })) : value,
			),
		},
	],
});

oracleProperty<History, Expected>({
	id: "dispatch-calls",
	owns: ["src/engine/provider/dispatch.ts", "src/engine/provider/combine.ts"],
	law: {
		statement:
			"For every list of reads, provider shape and fault, the host is asked once per group (or in one answerMany call with one entry per group), a merged read carrying its members' measures once each, no labels, and every level any of them wants, and again alone only for each read of a failed group, once, and never after a stop or with fallback off.",
		authority:
			"docs/custom-data-layer.md, combines (its measures once each, named m1..mn, with no labels), Which reads are merged, and When something fails",
		limits: `${LIMITS} The order of calls is left open, so they are compared as a sorted list.`,
	},
	...shared,
	check: (_plan, trace, expected) => judge(oneCall, ["calls"], trace, expected),
	calibrations: [
		{
			name: "a read asked again after a stop",
			law: oneCall,
			history: { constructed: "a merged call that times out" },
			corrupt: corrupt("calls", (value) =>
				Array.isArray(value) ? [...value, "alone 0"].toSorted(byText) : value,
			),
		},
		{
			name: "a merged call sent twice",
			law: oneCall,
			history: { constructed: "a merged call that answers" },
			corrupt: corrupt("calls", (value) =>
				Array.isArray(value) ? [...value, ...value].toSorted(byText) : value,
			),
		},
	],
});
