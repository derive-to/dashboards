import { z } from "zod";
import { LISTS } from "./aliases";
import { wireQuerySchema } from "./query";

// An agent's question: the query schema itself, after each entry is given its position as its id.
// An agent names entries as it likes (`revenue`, `m0`) or not at all, and reads answers as text,
// so the ids never show; every other rule of a query holds exactly as for `/query/run`.

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** Each id an entry was given, to its position's id: `revenue` in measures[0] to `m1`. */
function positions(query: Loose): Map<string, string> {
	const to = new Map<string, string>();
	for (const [list, prefix] of LISTS) {
		const entries = query[list];
		if (!Array.isArray(entries)) continue;
		for (const [i, entry] of entries.entries())
			if (isObject(entry) && typeof entry["id"] === "string")
				to.set(entry["id"], `${prefix}${i + 1}`);
	}
	return to;
}

/**
 * The query with each entry's id set to its position, given or not, and every reference to a
 * given id (a formula's `ref`, `rankBy.by`, `order.by`) following it. A reference to an id no
 * entry has is left as it is, for the query schema to refuse by its path. Not a query: what is
 * not the shape of one is passed on as it is, for the schema to name.
 */
function renumbered(raw: unknown): unknown {
	if (!isObject(raw)) return raw;
	const to = positions(raw);
	const alias = (ref: unknown) => (typeof ref === "string" ? (to.get(ref) ?? ref) : ref);
	const formula = (node: unknown): unknown => {
		if (!isObject(node)) return node;
		if ("ref" in node) return { ...node, ref: alias(node["ref"]) };
		const args = node["args"];
		return Array.isArray(args) ? { ...node, args: args.map((arg: unknown) => formula(arg)) } : node;
	};
	const rank = (entry: Loose) => {
		const by = entry["rankBy"];
		return isObject(by) ? { ...entry, rankBy: { ...by, by: alias(by["by"]) } } : entry;
	};
	const each = (list: string, prefix: string, more: (entry: Loose) => Loose = (e) => e) => {
		const entries = raw[list];
		if (!Array.isArray(entries)) return {};
		const out = entries.map((e: unknown, i) =>
			isObject(e) ? more({ ...e, id: `${prefix}${i + 1}` }) : e,
		);
		return { [list]: out };
	};
	const order = raw["order"];
	return {
		...raw,
		...each("measures", "m"),
		...each("dimensions", "d", rank),
		...each("calc", "c", (c) => ({ ...c, formula: formula(c["formula"]) })),
		...(Array.isArray(order)
			? { order: order.map((o: unknown) => (isObject(o) ? { ...o, by: alias(o["by"]) } : o)) }
			: {}),
	};
}

/** A question as an agent's tool takes it: `kind` optional, since there is one, and any ids or none. */
export const agentQuerySchema = z.preprocess(
	(raw) => renumbered(isObject(raw) ? { kind: "aggregate", ...raw } : raw),
	wireQuerySchema,
);
