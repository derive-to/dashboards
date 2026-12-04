import { aliasPart } from "./alias";
import { stripIds } from "./filter";
import type {
	CalcAlias,
	DimensionAlias,
	EntryId,
	FormulaNode,
	MeasureAlias,
	StoredFormulaNode,
	StoredQuery,
	WireQuery,
} from "./types";

export type Alias = MeasureAlias | DimensionAlias | CalcAlias;
type Aliases = ReadonlyMap<EntryId, Alias>;

export class QueryReferenceError extends Error {
	readonly entryId: EntryId;
	constructor(entryId: EntryId, where: string) {
		super(`${where} refers to "${entryId}", which is not an entry of this query.`);
		this.name = "QueryReferenceError";
		this.entryId = entryId;
	}
}

type Defined<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & {
	[K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

/** Drops keys whose value is undefined, so an absent option stays absent. */
function defined<T extends object>(value: T): Defined<T> {
	const kept = Object.entries(value).filter(([, v]) => v !== undefined);
	// Object.fromEntries cannot carry the key filter in its type; `kept` is exactly that filter.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return Object.fromEntries(kept) as Defined<T>;
}

function isValueAlias(alias: Alias | undefined): alias is MeasureAlias | CalcAlias {
	return alias !== undefined && !alias.startsWith("d");
}

/** A calc that comes after the one reading it, which a formula cannot read. */
function laterCalc(alias: Alias, calcIndex: number): boolean {
	const { kind, index } = aliasPart(alias);
	return kind === "calc" && index + 1 > calcIndex;
}

/** The value a calc reads as, on the wire: none where its entry is gone or is no value. */
function readsAsOf(
	entry: EntryId | undefined,
	aliases: ReadonlyMap<EntryId, Alias>,
): MeasureAlias | CalcAlias | undefined {
	const alias = entry === undefined ? undefined : aliases.get(entry);
	return isValueAlias(alias) ? alias : undefined;
}

/** A stored query's entries with their aliases, in stored order: m1.. for measures, d1.. for dimensions, c1.. for calcs. */
const aliasPairs = (stored: StoredQuery): (readonly [EntryId, Alias])[] => [
	...stored.measures.map((entry, i) => [entry.id, `m${i + 1}`] as const),
	...(stored.dimensions ?? []).map((entry, i) => [entry.id, `d${i + 1}`] as const),
	...(stored.calc ?? []).map((entry, i) => [entry.id, `c${i + 1}`] as const),
];

/**
 * The alias each entry of a stored query has in the query that runs, and so the id of its
 * column in an answer, by the entry's editing id. For a reader that names entries as the
 * widget does (a `display` option) and must find them in an answer. Of two entries with one id
 * (which `toWire` refuses) the later is kept.
 */
export function entryAliases(stored: StoredQuery): ReadonlyMap<EntryId, Alias> {
	return new Map(aliasPairs(stored));
}

/**
 * The entry of a stored query a name means, by the entry's own id. A name is read as a renderer
 * and the display's check read it: as an entry's own id first, so a group whose own id is "m1"
 * is that group, else as the id an entry's column has in an answer (m1, d1, c1). None when the
 * query has no such entry.
 */
export function entryNamed(stored: StoredQuery, name: string): EntryId | undefined {
	const aliases = entryAliases(stored);
	if (aliases.has(name)) return name;
	return [...aliases].find(([, alias]) => alias === name)?.[0];
}

/** The aliases of a query that runs: as `entryAliases`, refusing two entries with one id. */
function assignAliases(stored: StoredQuery): Aliases {
	const pairs = aliasPairs(stored);
	const aliases = new Map(pairs);
	const repeated = pairs.find(([id], i) => pairs.findIndex(([other]) => other === id) !== i);
	if (repeated) throw new QueryReferenceError(repeated[0], "Two entries share an id; one");
	return aliases;
}

/** A calc may refer to measures and to calcs before it, never to itself or a later calc. */
function rewriteFormula(
	node: StoredFormulaNode,
	aliases: Aliases,
	calcIndex: number,
	where: string,
): FormulaNode {
	if ("lit" in node) return { lit: node.lit };
	if ("op" in node && node.op === "abs")
		return { op: "abs", args: [rewriteFormula(node.args[0], aliases, calcIndex, where)] };
	if ("op" in node) {
		const [left, right] = node.args;
		return {
			op: node.op,
			args: [
				rewriteFormula(left, aliases, calcIndex, where),
				rewriteFormula(right, aliases, calcIndex, where),
			],
		};
	}
	const alias = aliases.get(node.ref);
	if (!isValueAlias(alias) || laterCalc(alias, calcIndex))
		throw new QueryReferenceError(node.ref, where);
	return node.of === undefined ? { ref: alias } : { ref: alias, of: node.of };
}

/** A dimension's ranking names a measure or a calc. */
function rankOf(
	rank: { by: EntryId; dir: "asc" | "desc" },
	aliases: Aliases,
): { by: MeasureAlias | CalcAlias; dir: "asc" | "desc" } {
	const by = aliases.get(rank.by);
	if (!isValueAlias(by)) throw new QueryReferenceError(rank.by, "The ranking");
	return { by, dir: rank.dir };
}

function orderOf(stored: StoredQuery, aliases: Aliases): WireQuery["order"] {
	return stored.order?.map((entry) => {
		const by = aliases.get(entry.by);
		if (by === undefined) throw new QueryReferenceError(entry.by, "The order");
		return { by, dir: entry.dir };
	});
}

/**
 * Turns a stored query into the query that runs.
 *
 * Aliases are assigned in stored order, every calc and order reference is rewritten from an
 * editing id to an alias, and all ids are dropped. The returned map is kept outside the
 * cache key and is used to label result columns. Renaming every editing id leaves `wire`
 * unchanged.
 *
 * Throws `QueryReferenceError` for a reference to an entry that does not exist, for a calc
 * that refers to itself or to a later calc, and for two entries with one id.
 */
export function toWire(stored: StoredQuery): {
	wire: WireQuery;
	aliasToId: Record<string, EntryId>;
} {
	const aliases = assignAliases(stored);
	const wire: WireQuery = defined({
		kind: stored.kind,
		source: stored.source,
		measures: stored.measures.map((entry, i) =>
			defined({
				id: `m${i + 1}` as const,
				measure: entry.measure,
				filter: entry.filter && stripIds(entry.filter),
				label: entry.label,
				params: entry.params,
				places: entry.places,
				durationUnit: entry.durationUnit,
			}),
		),
		dimensions: stored.dimensions?.map((entry, i) =>
			defined({
				id: `d${i + 1}` as const,
				member: entry.member,
				label: entry.label,
				params: entry.params,
				limit: entry.limit,
				other: entry.other,
				rankBy: entry.rankBy && rankOf(entry.rankBy, aliases),
			}),
		),
		time: stored.time,
		filters: stored.filters && stripIds(stored.filters),
		calc: stored.calc?.map((entry, i) =>
			defined({
				id: `c${i + 1}` as const,
				formula: rewriteFormula(entry.formula, aliases, i, `Calc "${entry.id}"`),
				format: entry.format,
				label: entry.label,
				better: entry.better,
				readsAs: readsAsOf(entry.readsAs, aliases),
				places: entry.places,
				durationUnit: entry.durationUnit,
			}),
		),
		order: orderOf(stored, aliases),
		limit: stored.limit,
		other: stored.other,
		total: stored.total,
		fill: stored.fill,
		params: stored.params,
	});
	const aliasToId = Object.fromEntries([...aliases].map(([id, name]) => [name, id]));
	return { wire, aliasToId };
}
