import type { z } from "zod";
import type { FormulaNode, WireQuery } from "../query/types";

type Path = (string | number)[];
type Ref = { ref: string; path: Path };

const LISTS = [
	["measures", "m"],
	["dimensions", "d"],
	["calc", "c"],
] as const;

function formulaRefs(node: FormulaNode, path: Path): Ref[] {
	if ("ref" in node) return [{ ref: node.ref, path: [...path, "ref"] }];
	if ("args" in node) return node.args.flatMap((arg, i) => formulaRefs(arg, [...path, "args", i]));
	return [];
}

/** Every place a query names one of its own entries: its order, a dimension's rankBy, a calc's formula. */
function refsOf(query: WireQuery): Ref[] {
	return [
		...(query.order ?? []).map((o, i) => ({ ref: o.by, path: ["order", i, "by"] })),
		...(query.dimensions ?? []).flatMap((d, i) =>
			d.rankBy === undefined ? [] : [{ ref: d.rankBy.by, path: ["dimensions", i, "rankBy", "by"] }],
		),
		...(query.calc ?? []).flatMap((c, i) => formulaRefs(c.formula, ["calc", i, "formula"])),
	];
}

/** Each entry's id and the alias the engine reads it by: its position from 1 (the second dimension is d2). */
function positions(query: WireQuery): Map<string, string> {
	const map = new Map<string, string>();
	for (const [key, prefix] of LISTS)
		for (const [i, entry] of (query[key] ?? []).entries()) map.set(entry.id, `${prefix}${i + 1}`);
	return map;
}

/**
 * A query's ids are its own (m0, m1 or m1, m2 alike), each used once, and every reference names
 * one of them. Unchecked, an order on an id the query lacks reached the database as a column
 * position that does not exist.
 */
export function checkAliases(query: WireQuery, ctx: z.RefinementCtx): void {
	const seen = new Set<string>();
	for (const [key] of LISTS)
		for (const [i, entry] of (query[key] ?? []).entries()) {
			if (seen.has(entry.id))
				ctx.addIssue({
					code: "custom",
					path: [key, i, "id"],
					message: `The id "${entry.id}" is used twice; each measure, dimension and calc needs its own.`,
				});
			seen.add(entry.id);
		}
	for (const { ref, path } of refsOf(query))
		if (!seen.has(ref))
			ctx.addIssue({
				code: "custom",
				path,
				message: `"${ref}" names no entry of this query; it has ${[...seen].join(", ")}.`,
			});
}

/** Each position alias and the id the query gave that entry, to answer in the client's own ids. */
export function clientIds(query: WireQuery): Map<string, string> {
	return new Map([...positions(query)].map(([id, alias]) => [alias, id]));
}

/** The query with each id replaced by its position alias and every reference following it. */
export function positional<Q extends WireQuery>(query: Q): Q {
	const to = positions(query);
	const alias = <A extends string>(id: A): A => (to.get(id) ?? id) as A;
	const formula = (node: FormulaNode): FormulaNode =>
		"ref" in node
			? { ...node, ref: alias(node.ref) }
			: "args" in node
				? ({ ...node, args: node.args.map(formula) } as FormulaNode)
				: node;
	return {
		...query,
		measures: query.measures.map((m) => ({ ...m, id: alias(m.id) })),
		...(query.dimensions === undefined
			? {}
			: {
					dimensions: query.dimensions.map((d) => ({
						...d,
						id: alias(d.id),
						...(d.rankBy === undefined ? {} : { rankBy: { ...d.rankBy, by: alias(d.rankBy.by) } }),
					})),
				}),
		...(query.calc === undefined
			? {}
			: { calc: query.calc.map((c) => ({ ...c, id: alias(c.id), formula: formula(c.formula) })) }),
		...(query.order === undefined
			? {}
			: { order: query.order.map((o) => ({ ...o, by: alias(o.by) })) }),
	};
}
