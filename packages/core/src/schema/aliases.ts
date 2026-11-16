import type { z } from "zod";
import type { FormulaNode, WireQuery } from "../query/types";

const LISTS = [
	["measures", "m"],
	["dimensions", "d"],
	["calc", "c"],
] as const;

/**
 * Each entry's id is its position from 1 (the second dimension is d2): the engine, a drill and
 * an answer's columns all read entries by it, so a query has one id space. References to the
 * ids are checked with the rest of the query's closure.
 */
export function checkPositions(query: WireQuery, ctx: z.RefinementCtx): void {
	for (const [key, prefix] of LISTS)
		for (const [i, entry] of (query[key] ?? []).entries()) {
			const want = `${prefix}${i + 1}`;
			if (entry.id !== want)
				ctx.addIssue({
					code: "custom",
					path: [key, i, "id"],
					message: `Entry ${i + 1} of ${key} is "${want}", not "${entry.id}": an id is its entry's position from 1.`,
				});
		}
}

/**
 * The query with each id renumbered to its position and every reference following it: for an
 * agent's tool, which takes any ids and answers in text, so the ids never show.
 */
export function positional<Q extends WireQuery>(query: Q): Q {
	const to = new Map<string, string>();
	for (const [key, prefix] of LISTS)
		for (const [i, entry] of (query[key] ?? []).entries()) to.set(entry.id, `${prefix}${i + 1}`);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an id maps only to an id of its own list (m to m, d to d), so it keeps its kind
	const alias = <A extends string>(id: A): A => (to.get(id) ?? id) as A;
	// Each kind of node is rebuilt as itself, so its arguments keep their count.
	const formula = (node: FormulaNode): FormulaNode => {
		if ("ref" in node) return { ...node, ref: alias(node.ref) };
		if (!("args" in node)) return node;
		if (node.op === "abs") return { op: "abs", args: [formula(node.args[0])] };
		return { op: node.op, args: [formula(node.args[0]), formula(node.args[1])] };
	};
	const dimensions = query.dimensions?.map((d) => ({
		...d,
		id: alias(d.id),
		...(d.rankBy === undefined ? {} : { rankBy: { ...d.rankBy, by: alias(d.rankBy.by) } }),
	}));
	const calc = query.calc?.map((c) => ({ ...c, id: alias(c.id), formula: formula(c.formula) }));
	const order = query.order?.map((o) => ({ ...o, by: alias(o.by) }));
	return {
		...query,
		measures: query.measures.map((m) => ({ ...m, id: alias(m.id) })),
		...(dimensions === undefined ? {} : { dimensions }),
		...(calc === undefined ? {} : { calc }),
		...(order === undefined ? {} : { order }),
	};
}
