import type { BoundFilter, ValueLeaf } from "@derive-to/dashboards-core";
import { type PageWords, valueWords } from "./words";

// A receipt's filter in words, for the "How this was worked out" block: each field by the name
// its reader knows it by (from `/meta`, stored beside the answer), each test in words. No
// writer of a whole filter tree in words exists elsewhere in the library: the filter bar says
// a control's pick, which is one field and one test.

/** How a page names a field or a join: by its label where it has one, else by its id. */
type Named = (id: string) => string;

const BETWEEN_SEPARATOR = " – ";

/** One test on one field, in words: "Status is any of Open, Review". */
function leafWords(leaf: ValueLeaf, name: Named, words: PageWords): string {
	const field = name(leaf.member);
	const op = words.op[leaf.op];
	if (leaf.op === "set" || leaf.op === "notSet") return `${field} ${op}`;
	const values = leaf.values.map((v) => valueWords(v, words));
	const said = leaf.op === "between" ? values.join(BETWEEN_SEPARATOR) : values.join(", ");
	return `${field} ${op} ${said}`;
}

/** A filter as one clause; a group inside another in brackets, so "and" and "or" read right. */
function filterClause(filter: BoundFilter, name: Named, words: PageWords): string {
	const inner = (f: BoundFilter) => {
		const said = filterClause(f, name, words);
		return "all" in f || "any" in f ? `(${said})` : said;
	};
	if ("all" in filter) return filter.all.map(inner).join(` ${words.and} `);
	if ("any" in filter) return filter.any.map(inner).join(` ${words.or} `);
	if ("not" in filter) return words.not(filterClause(filter.not, name, words));
	if ("some" in filter)
		return words.some(name(filter.some.join), filterClause(filter.some.where, name, words));
	if ("none" in filter)
		return words.none(name(filter.none.join), filterClause(filter.none.where, name, words));
	return leafWords(filter, name, words);
}

/**
 * A filter as a list of what each row had to be: the parts of a top-level "all" each on their
 * own, anything else as one clause. An empty "all" filters nothing, and says nothing.
 */
export function filterLines(filter: BoundFilter, name: Named, words: PageWords): string[] {
	if ("all" in filter) return filter.all.map((f) => filterClause(f, name, words));
	return [filterClause(filter, name, words)];
}
