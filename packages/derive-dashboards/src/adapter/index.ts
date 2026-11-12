// For adapter authors: the store adapter every SQL ORM adapter is built on.
export { type SqlRunner, sqlAdapter } from "./sql-adapter";
export type { Statement } from "./statement";

/** A statement as a tag function's arguments: `tag(...asTemplate(s))`. */
export function asTemplate(s: {
	strings: readonly string[];
	values: readonly unknown[];
}): [TemplateStringsArray, ...unknown[]] {
	const strings = Object.assign([...s.strings], { raw: [...s.strings] });
	return [strings, ...s.values];
}
