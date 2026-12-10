import { z } from "zod";
import { LISTS } from "./aliases";
import { withNullOpValues } from "./null-ops";
import { wireQuerySchema } from "./query";

// An agent's question: the query schema itself, after each entry is given its position as its id.
// An agent names entries as it likes (`revenue`, `m0`) or not at all, and reads answers as text,
// so the ids never show. A filter may come as a list of conditions, which is all of them, and
// "is set" needs no values, as for every query from outside. Every other rule of a query holds
// exactly as for `/query/run`.

type Loose = Record<string, unknown>;
type Path = (string | number)[];
type Problem = { path: Path; message: string };
const isObject = (v: unknown): v is Loose =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** Each id an entry was given, to its position's id (`revenue` in measures[0] to `m1`), and each id given twice, at every place. */
function positions(query: Loose): { to: Map<string, string>; twice: Problem[] } {
	const given = LISTS.flatMap(([list, prefix]) => {
		const entries = query[list];
		return Array.isArray(entries)
			? entries.flatMap((entry: unknown, i) => {
					const id: unknown = isObject(entry) ? entry["id"] : undefined;
					return typeof id === "string"
						? [{ id, position: `${prefix}${i + 1}`, path: [list, i, "id"] }]
						: [];
				})
			: [];
	});
	const ids = given.map((g) => g.id);
	const twice = given
		.filter(({ id }) => ids.indexOf(id) !== ids.lastIndexOf(id))
		.map(({ id, path }) => ({
			path,
			message: `"${id}" is the id of more than one entry; give each entry its own id.`,
		}));
	return { to: new Map(given.map((g) => [g.id, g.position])), twice };
}

/**
 * The query with each entry's id set to its position, given or not, and every reference to a
 * given id (a formula's `ref`, `rankBy.by`, `order.by`) following it. A reference to an id no
 * entry has, and not a position, is refused at its path, naming the ids there are.
 */
function renumbered(raw: Loose): { query: Loose; problems: Problem[] } {
	const { to, twice } = positions(raw);
	const dangling: Problem[] = [];
	const ids = [...to.keys()].map((id) => `"${id}"`).join(", ");
	const alias = (ref: unknown, path: Path) => {
		if (typeof ref !== "string") return ref;
		const position = to.get(ref);
		if (position === undefined && !/^[mdc]\d+$/u.test(ref))
			dangling.push({
				path,
				message: `"${ref}" is not the id of an entry of this question. ${ids === "" ? "No entry has an id." : `The ids are ${ids}.`}`,
			});
		return position ?? ref;
	};
	const formula = (node: unknown, at: Path): unknown => {
		if (!isObject(node)) return node;
		if ("ref" in node) return { ...node, ref: alias(node["ref"], [...at, "ref"]) };
		const args = node["args"];
		return Array.isArray(args)
			? { ...node, args: args.map((arg: unknown, i) => formula(arg, [...at, "args", i])) }
			: node;
	};
	const by = (entry: Loose, at: Path) => ({ ...entry, by: alias(entry["by"], [...at, "by"]) });
	const each = (list: string, more: (entry: Loose, at: Path) => Loose, prefix = "") => {
		const entries = raw[list];
		if (!Array.isArray(entries)) return {};
		const out = entries.map((e: unknown, i) =>
			isObject(e) ? more(prefix === "" ? e : { ...e, id: `${prefix}${i + 1}` }, [list, i]) : e,
		);
		return { [list]: out };
	};
	const rank = (d: Loose, at: Path) =>
		isObject(d["rankBy"]) ? { ...d, rankBy: by(d["rankBy"], [...at, "rankBy"]) } : d;
	const query = {
		...raw,
		...each("measures", (m) => m, "m"),
		...each("dimensions", rank, "d"),
		...each("calc", (c, at) => ({ ...c, formula: formula(c["formula"], [...at, "formula"]) }), "c"),
		...each("order", by),
	};
	return { query, problems: [...twice, ...dangling] };
}

/** A filter given as a list of conditions is all of them. Anything else is as it came. */
const allOf = (filter: unknown): unknown => (Array.isArray(filter) ? { all: filter } : filter);

/** The question with each filter that came as a list, its own or a measure's, read as all of its conditions. */
function listedFilters(raw: Loose): Loose {
	const measures = raw["measures"];
	return {
		...raw,
		...("filters" in raw ? { filters: allOf(raw["filters"]) } : {}),
		...(Array.isArray(measures)
			? {
					measures: measures.map((m: unknown) =>
						isObject(m) && "filter" in m ? { ...m, filter: allOf(m["filter"]) } : m,
					),
				}
			: {}),
	};
}

/**
 * The question renumbered, or refused at the ids it gives twice and the references it leaves
 * dangling. Its filters are read as an agent writes them: a list as all of its conditions, and
 * "is set" or "is not set" with no values as the empty list every other query from outside is given.
 */
function asQuery(raw: unknown, ctx: z.RefinementCtx): unknown {
	if (!isObject(raw)) return raw;
	const { query, problems } = renumbered({ kind: "aggregate", ...listedFilters(raw) });
	for (const { path, message } of problems)
		ctx.addIssue({ code: "custom", path, message, input: raw });
	return withNullOpValues(query);
}

/** A question as an agent's tool takes it: `kind` optional, since there is one, and any ids or none. */
export const agentQuerySchema = z.preprocess(asQuery, wireQuerySchema);
