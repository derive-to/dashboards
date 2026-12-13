import { z } from "zod";
import { LISTS } from "../query/lists";
import { entryIds, isObject, listedFilters } from "../query/written";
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

function positions(raw: Loose) {
	const named = entryIds(raw);
	const numbered = { ...raw };
	const given: { id: string; position: string; path: Path }[] = [];
	for (const [list, prefix] of LISTS) {
		const entries = named[list];
		if (!Array.isArray(entries)) continue;
		numbered[list] = entries.map((entry: unknown, i) => {
			if (!isObject(entry)) return entry;
			const id = entry["id"];
			const position = `${prefix}${i + 1}`;
			if (typeof id === "string") given.push({ id, position, path: [list, i, "id"] });
			return { ...entry, id: position };
		});
	}
	const ids = given.map((g) => g.id);
	const twice = given
		.filter(({ id }) => ids.indexOf(id) !== ids.lastIndexOf(id))
		.map(({ id, path }) => ({
			path,
			message: `"${id}" is the id of more than one entry; give each entry its own id.`,
		}));
	return { numbered, to: new Map(given.map((g) => [g.id, g.position])), twice };
}

/**
 * The query with each entry's id set to its position, given or not, and every reference to a
 * given id (`ref`, `readsAs`, `rankBy.by`, `order.by`) following it. A reference to an id no
 * entry has, and not a position, is refused at its path, naming the ids there are.
 */
function renumbered(raw: Loose): { query: Loose; problems: Problem[] } {
	const { numbered, to, twice } = positions(raw);
	const dangling: Problem[] = [];
	const ids = [...to.keys()].map((id) => `"${id}"`).join(", ");
	const query = mapQueryReferences(numbered, (ref, path) => {
		const position = to.get(ref);
		if (position === undefined && !/^[mdc]\d+$/u.test(ref))
			dangling.push({
				path,
				message: `"${ref}" is not the id of an entry of this question. ${ids === "" ? "No entry has an id." : `The ids are ${ids}.`}`,
			});
		return position ?? ref;
	});
	return { query, problems: [...twice, ...dangling] };
}

/** Rewrite the names used in a question without touching entry ids, field names, labels or filter values. */
export function mapQueryReferences(
	raw: Loose,
	resolve: (name: string, path: Path) => string,
): Loose {
	const alias = (id: unknown, path: Path) => (typeof id === "string" ? resolve(id, path) : id);
	const formula = (node: unknown, at: Path): unknown => {
		if (!isObject(node)) return node;
		if ("ref" in node) return { ...node, ref: alias(node["ref"], [...at, "ref"]) };
		const args = node["args"];
		return Array.isArray(args)
			? { ...node, args: args.map((arg: unknown, i) => formula(arg, [...at, "args", i])) }
			: node;
	};
	const by = (entry: Loose, at: Path) => ({ ...entry, by: alias(entry["by"], [...at, "by"]) });
	const each = (list: string, more: (entry: Loose, at: Path) => Loose) => {
		const entries = raw[list];
		if (!Array.isArray(entries)) return {};
		const out = entries.map((e: unknown, i) => (isObject(e) ? more(e, [list, i]) : e));
		return { [list]: out };
	};
	const rank = (d: Loose, at: Path) =>
		isObject(d["rankBy"]) ? { ...d, rankBy: by(d["rankBy"], [...at, "rankBy"]) } : d;
	const calc = (c: Loose, at: Path) => ({
		...c,
		formula: formula(c["formula"], [...at, "formula"]),
		...("readsAs" in c ? { readsAs: alias(c["readsAs"], [...at, "readsAs"]) } : {}),
	});
	return {
		...raw,
		...each("dimensions", rank),
		...each("calc", calc),
		...each("order", by),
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
