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

export class QueryReferenceError extends Error {
	readonly entryId: EntryId;
	constructor(entryId: EntryId, where: string) {
		super(`${where} refers to "${entryId}", which is not an entry of this query.`);
		this.name = "QueryReferenceError";
		this.entryId = entryId;
	}
}

/**
 * Turns a stored query into the query that runs.
 *
 * Aliases are assigned in stored order (m1.., d1.., c1..), every calc and order reference is
 * rewritten from an editing id to an alias, and all ids are dropped. The returned map is kept
 * outside the cache key and is used to label result columns. Renaming every editing id leaves
 * `wire` unchanged.
 *
 * Throws `QueryReferenceError` for a reference to an entry that does not exist, or for a calc
 * that refers to itself or to a later calc.
 */
export function toWire(stored: StoredQuery): {
	wire: WireQuery;
	aliasToId: Record<string, EntryId>;
} {
	const aliasToId: Record<string, EntryId> = {};
	const idToAlias = new Map<EntryId, Alias>();
	const bind = (id: EntryId, alias: Alias) => {
		if (idToAlias.has(id)) {
			throw new QueryReferenceError(id, "Two entries share an id; one");
		}
		idToAlias.set(id, alias);
		aliasToId[alias] = id;
	};

	const measures = stored.measures.map((entry, i) => {
		const as: MeasureAlias = `m${i + 1}`;
		bind(entry.id, as);
		return {
			as,
			measure: entry.measure,
			...(entry.filter ? { filter: stripIds(entry.filter) } : {}),
			...(entry.label !== undefined ? { label: entry.label } : {}),
		};
	});

	const dimensions = stored.dimensions?.map((entry, i) => {
		const as: DimensionAlias = `d${i + 1}`;
		bind(entry.id, as);
		return { as, member: entry.member };
	});

	// A calc may refer to measures and to calcs before it, so each is bound after it is rewritten.
	const calc = stored.calc?.map((entry, i) => {
		const as: CalcAlias = `c${i + 1}`;
		const formula = rewriteFormula(entry.formula, idToAlias, `Calc "${entry.id}"`);
		bind(entry.id, as);
		return { as, formula, ...(entry.format ? { format: entry.format } : {}) };
	});

	const order = stored.order?.map((entry) => {
		const by = idToAlias.get(entry.by);
		if (!by) throw new QueryReferenceError(entry.by, "The order");
		return { by, dir: entry.dir };
	});

	const wire: WireQuery = {
		kind: stored.kind,
		source: stored.source,
		measures,
		...(dimensions ? { dimensions } : {}),
		...(stored.time ? { time: stored.time } : {}),
		...(stored.filters ? { filters: stripIds(stored.filters) } : {}),
		...(calc ? { calc } : {}),
		...(order ? { order } : {}),
		...(stored.limit !== undefined ? { limit: stored.limit } : {}),
		...(stored.other !== undefined ? { other: stored.other } : {}),
		...(stored.total !== undefined ? { total: stored.total } : {}),
		...(stored.fill !== undefined ? { fill: stored.fill } : {}),
		...(stored.timezone !== undefined ? { timezone: stored.timezone } : {}),
	};
	return { wire, aliasToId };
}

function rewriteFormula(
	node: StoredFormulaNode,
	idToAlias: ReadonlyMap<EntryId, Alias>,
	where: string,
): FormulaNode {
	if ("lit" in node) return { lit: node.lit };
	if ("ref" in node) {
		const alias = idToAlias.get(node.ref);
		if (!alias || alias.startsWith("d")) throw new QueryReferenceError(node.ref, where);
		return { ref: alias as MeasureAlias | CalcAlias };
	}
	return {
		op: node.op,
		args: [
			rewriteFormula(node.args[0], idToAlias, where),
			rewriteFormula(node.args[1], idToAlias, where),
		],
	};
}
