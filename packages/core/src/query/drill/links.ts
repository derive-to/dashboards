import type { Primitive } from "../../types/primitives";

/**
 * Where each source's items open in the host's app, by source: a path or URL template, such as
 * `{ order: "/orders/{id}" }`. `{id}` is the item's id: its key's value for a key of one
 * column, its values as JSON for a compound key. `{key.<column>}` is one value of its key. Each
 * is encoded for a URL. An item whose key is hidden (`records.key: "hide"`, or a key column a
 * sensitive field reads) carries no key and gets no link. Plain data, so a server component,
 * the React UI and an agent share it. Typed by source from the model with `ItemLinksFor<M>`.
 */
export type ItemLinks = Readonly<Record<string, string>>;

/** The source names of a model. */
type SourcesOf<M> = M extends { sources: infer S } ? keyof S & string : string;

/**
 * A link template per source of a model: `L`, the map as written, may name no other source, so
 * a misspelled one does not compile.
 */
export type ItemLinksFor<M, L = unknown> = Readonly<Partial<Record<SourcesOf<M>, string>>> & {
	readonly [K in Exclude<keyof L, SourcesOf<M>>]: never;
};

/** The parts a link template may name: `{id}` and `{key.<column>}`. */
export const LINK_PART = /\{(id|key\.[^{}]+)\}/gu;

/**
 * What is wrong with a link template for a source with this key, in words; none when it is right.
 * A template starts with "/" or a scheme, and names only {id} and {key.<column>} of that key.
 */
export function linkTemplateIssues(template: string, key: readonly string[]): string[] {
	const issues: string[] = [];
	if (!/^(?:\/|[a-z][a-z\d+.-]*:)/iu.test(template))
		issues.push(`"${template}": a link starts with "/" or a scheme ("https://").`);
	// A link a person clicks never runs script: the schemes a browser executes are refused.
	if (/^\s*(?:javascript|vbscript|data):/iu.test(template))
		issues.push(`"${template}": a link cannot run script or carry inline data.`);
	for (const [, part = ""] of template.matchAll(/\{([^{}]*)\}/gu)) {
		const column = part.startsWith("key.") ? part.slice(4) : undefined;
		if (part !== "id" && column === undefined)
			issues.push(`names {${part}}: a template names {id} or {key.<column>} only.`);
		if (column !== undefined && !key.includes(column))
			issues.push(
				`names {${part}}, but "${column}" is not a column of the source's key (${key.join(", ")}).`,
			);
	}
	return issues;
}

/** The link to one item, or undefined when its source has no template, its key is hidden, or a part is missing. */
export function itemLink(
	links: ItemLinks | undefined,
	item: { source: string; id: string; key?: Readonly<Record<string, Primitive>> },
): string | undefined {
	const template = links?.[item.source];
	if (template === undefined || item.key === undefined) return undefined;
	let missing = false;
	const link = template.replaceAll(LINK_PART, (_all, part: string) => {
		const value = part === "id" ? item.id : item.key?.[part.slice(4)];
		if (value === undefined || value === null) missing = true;
		return encodeURIComponent(String(value ?? ""));
	});
	return missing ? undefined : link;
}
