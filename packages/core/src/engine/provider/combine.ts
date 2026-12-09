// Reads that differ only in their measures, asked of a provider that `combines` as one read:
// the planner (which reads may share one), the combined read, and each read's own answer cut
// back out of the combined one. Pure; the runtime's read batch calls it through `dispatch`.

import { EngineError } from "../../error/refusal";
import type { WireQuery } from "../../query/types";
import { canonical } from "../../value/canonical";
import type { HostRows } from "../custom/request";
import type { ProviderAnswer, ProviderLevels, ProviderRead, ProviderWants } from "./request";

/** The most measures one query carries (`WireQuery.measures`). */
export const MOST_MEASURES = 20;

type Measure = WireQuery["measures"][number];

/** What a measure reads, whatever it is called or how it is written: its member, filter and params. */
export function measureIdentity(measure: Measure): string {
	return canonical({
		measure: measure.measure,
		...(measure.filter === undefined ? {} : { filter: measure.filter }),
		...(measure.params === undefined ? {} : { params: measure.params }),
	});
}

/**
 * Whether a read may share a call at all. Never: a dimension that keeps its own top values (its
 * `limit`, `rankBy` or `other`, ranked by a measure), an order that names a calculation, or no
 * measures or more than a query holds.
 */
function combinable(query: WireQuery): boolean {
	const own = new Set<string>(query.measures.map((m) => m.id));
	const dims = new Set<string>((query.dimensions ?? []).map((d) => d.id));
	const sized = query.measures.length > 0 && query.measures.length <= MOST_MEASURES;
	const uncut = (query.dimensions ?? []).every(
		(d) => d.limit === undefined && d.rankBy === undefined && d.other === undefined,
	);
	const byColumns = (query.order ?? []).every((entry) => own.has(entry.by) || dims.has(entry.by));
	return sized && uncut && byColumns;
}

/** What names a measure the same in two reads: by default `measureIdentity`. */
export type Identity = (measure: Measure) => string;

/**
 * The order with each measure named by what it reads, so reads that call it differently agree;
 * absent when the query has none (`[]` is an order: no row order at all).
 */
function taggedOrder(query: WireQuery, identity: Identity) {
	const byAlias = new Map<string, string>(query.measures.map((m) => [m.id, identity(m)]));
	return query.order?.map((entry) => {
		const id = byAlias.get(entry.by);
		return id === undefined
			? { dimension: entry.by, dir: entry.dir }
			: { measure: id, dir: entry.dir };
	});
}

const hasDimension = (query: WireQuery) => (query.dimensions?.length ?? 0) > 0;

/** The dimensions without their labels, which no provider reads. */
const unlabelled = (query: WireQuery) =>
	query.dimensions?.map(({ label: _label, ...dimension }) => dimension);

/**
 * What two reads must share to be asked as one, before it is written as a key: the whole read
 * but its levels, its measures, its calculations, its `total` and every label, with its order in
 * measure identities. With no order and a dimension, the default order (the first measure,
 * descending) is in it too: `[]` is not absent (`result/order.ts` reads `order ?? fallback`).
 * `undefined` when the read is never combined.
 */
export function keyParts(read: ProviderRead, identity: Identity = measureIdentity) {
	const { query } = read;
	if (!combinable(query)) return null;
	const {
		measures,
		calc: _calc,
		total: _total,
		order: _order,
		dimensions: _dimensions,
		...rest
	} = query;
	const { wants: _wants, query: _query, ...around } = read;
	const first = measures[0];
	return {
		around,
		query: { ...rest, dimensions: unlabelled(query) },
		order: taggedOrder(query, identity),
		...(query.order === undefined && hasDimension(query) && first !== undefined
			? { first: identity(first) }
			: {}),
	};
}

/** `keyParts` as one text, the same for two reads exactly when they may be asked as one. */
export function combineKey(read: ProviderRead, identity: Identity = measureIdentity) {
	const parts = keyParts(read, identity);
	return parts === null ? undefined : canonical(parts);
}

/** One read of a group: where it was in the list, its own measures' places in the union, and what it came with. */
export type Member<T> = { at: number; columns: readonly number[]; item: T };

/** Reads asked as one: the read sent (the member's own when alone), and its members. */
export type Group<T> = { read: ProviderRead; members: readonly Member<T>[] };

const anyOf = (all: readonly ProviderWants[]): ProviderWants => ({
	totals: all.some((w) => w.totals),
	whole: all.some((w) => w.whole),
	other: all.some((w) => w.other),
});

/** The one read a group of more than one sends: the union of its measures, named `m1..mn`. */
function combinedRead(
	lead: ProviderRead,
	reads: readonly ProviderRead[],
	union: readonly Measure[],
	identity: Identity,
): ProviderRead {
	const wants = anyOf(reads.map((r) => r.wants));
	const alias = new Map(union.map((m, i) => [identity(m), `m${i + 1}` as const]));
	const own = new Map<string, string>(lead.query.measures.map((m) => [m.id, identity(m)]));
	const { measures: _m, calc: _c, total: _t, order, dimensions: _d, ...rest } = lead.query;
	const dimensions = unlabelled(lead.query);
	const query: WireQuery = {
		...rest,
		measures: union.map((m, i) => ({
			id: `m${i + 1}`,
			measure: m.measure,
			...(m.filter === undefined ? {} : { filter: m.filter }),
			...(m.params === undefined ? {} : { params: m.params }),
		})),
		...(dimensions === undefined ? {} : { dimensions }),
		...(order === undefined
			? {}
			: {
					order: order.map((entry) => {
						const id = own.get(entry.by);
						const by = id === undefined ? undefined : alias.get(id);
						return { by: by ?? entry.by, dir: entry.dir };
					}),
				}),
		...(wants.totals ? { total: true } : {}),
	};
	return { ...lead, query, wants };
}

/** How the planner names reads and measures: `combineKey` and `measureIdentity` unless a test mutates them. */
export type Planning = { key: (read: ProviderRead) => string | undefined; identity: Identity };

const PLANNING: Planning = { key: combineKey, identity: measureIdentity };

/**
 * The calls for `items` (each with its `read`): reads with one key grouped, in the order given,
 * while their union of measures fits one query; a read that would take it past the cap starts the
 * next group, so no read is ever split. A read never combined, or alone in its group, is sent as
 * it is; with `apart` (a provider that does not combine), every read is. Each member carries its
 * item.
 */
export function planReads<T extends { readonly read: ProviderRead }>(
	items: readonly T[],
	{ how = PLANNING, apart }: { how?: Planning; apart: boolean },
): Group<T>[] {
	type Open = {
		lead: ProviderRead;
		reads: ProviderRead[];
		members: Member<T>[];
		union: Measure[];
		ids: string[];
	};
	const groups: Open[] = [];
	const open = new Map<string | symbol, Open>();
	items.forEach((item, at) => {
		const { read } = item;
		// A read never combined has a key of its own, which no other read finds.
		const key: string | symbol = (apart ? undefined : how.key(read)) ?? Symbol("alone");
		const ids = read.query.measures.map((m) => how.identity(m));
		const fits = (current: Open) =>
			current.ids.length + new Set(ids.filter((id) => !current.ids.includes(id))).size <=
			MOST_MEASURES;
		const start = (): Open => {
			const fresh: Open = { lead: read, reads: [], members: [], union: [], ids: [] };
			groups.push(fresh);
			return fresh;
		};
		const current = open.get(key);
		const group = current !== undefined && fits(current) ? current : start();
		open.set(key, group);
		for (const measure of read.query.measures) {
			const id = how.identity(measure);
			if (!group.ids.includes(id)) {
				group.ids.push(id);
				group.union.push(measure);
			}
		}
		const into = group;
		into.reads.push(read);
		into.members.push({ at, columns: ids.map((id) => into.ids.indexOf(id)), item });
	});
	return groups.map((g) => ({
		read: g.reads.length === 1 ? g.lead : combinedRead(g.lead, g.reads, g.union, how.identity),
		members: g.members,
	}));
}

const invalid = (message: string) => new EngineError("ANSWER_INVALID", message);

/** The cells before the measures in a row of each level. */
function leads(query: WireQuery) {
	const bucket = query.time?.grain === undefined ? 0 : 1;
	return {
		rows: bucket + (query.dimensions?.length ?? 0),
		totals: bucket,
		other: bucket,
		whole: 0,
	};
}

type LevelName = "rows" | "totals" | "other" | "whole";

function checkLevel(level: unknown, name: string, width: number): void {
	if (!Array.isArray(level) || !level.every((row) => Array.isArray(row)))
		throw invalid(`The combined answer's "${name}" is missing or not a list of rows.`);
	for (const row of level as unknown[][])
		if (row.length !== width)
			throw invalid(
				`A row of the combined answer's "${name}" has ${row.length} cells, not ${width}.`,
			);
}

function checkLevels(
	levels: unknown,
	read: ProviderRead,
	names: readonly LevelName[],
	period: string,
): asserts levels is ProviderLevels {
	if (typeof levels !== "object" || levels === null)
		throw invalid(`The combined answer's ${period} is missing or not an object.`);
	const lead = leads(read.query);
	const n = read.query.measures.length;
	const given = new Map<string, unknown>(Object.entries(levels));
	for (const name of names) {
		// A level the read did not ask for is not read, so it is not checked either.
		if (name !== "rows" && !read.wants[name]) continue;
		checkLevel(given.get(name), name, lead[name] + n);
	}
}

/**
 * Whether a combined read's answer has the whole shape it asked for: every level it wants, in
 * the period asked and the comparison period, each row as wide as its layout. Anything else
 * fails the group, so its reads are asked again alone.
 */
export function checkCombined(
	answer: unknown,
	read: ProviderRead,
): asserts answer is ProviderAnswer {
	checkLevels(answer, read, ["rows", "totals", "other", "whole"], "period");
	if (read.compare === undefined) return;
	const compare: unknown = "compare" in answer ? answer.compare : undefined;
	checkLevels(compare, read, ["rows", "totals", "whole"], "comparison");
}

function cut(rows: HostRows, lead: number, columns: readonly number[]): HostRows {
	return rows.map((row) => [...row.slice(0, lead), ...columns.map((c) => row[lead + c] ?? null)]);
}

function cutLevels(
	levels: ProviderLevels,
	read: ProviderRead,
	columns: readonly number[],
	withOther: boolean,
): ProviderLevels {
	const lead = leads(read.query);
	const { wants } = read;
	return {
		rows: cut(levels.rows, lead.rows, columns),
		...(wants.totals && levels.totals !== undefined
			? { totals: cut(levels.totals, lead.totals, columns) }
			: {}),
		...(wants.whole && levels.whole !== undefined ? { whole: cut(levels.whole, 0, columns) } : {}),
		...(withOther && wants.other && levels.other !== undefined
			? { other: cut(levels.other, lead.other, columns) }
			: {}),
	};
}

/**
 * One member's own answer out of its group's: its measures' columns in its own order, the levels
 * it asked for and no other, its comparison, and `truncated`. Cells pass as given.
 */
export function memberAnswer(
	answer: ProviderAnswer,
	read: ProviderRead,
	member: Pick<Member<unknown>, "columns">,
): ProviderAnswer {
	const own = cutLevels(answer, read, member.columns, true);
	const before =
		read.compare === undefined || answer.compare === undefined
			? undefined
			: cutLevels(answer.compare, read, member.columns, false);
	return {
		...own,
		...(before === undefined ? {} : { compare: before }),
		...(answer.truncated === true ? { truncated: true } : {}),
	};
}
