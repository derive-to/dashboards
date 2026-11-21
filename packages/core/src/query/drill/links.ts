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
const LINK_PART = /\{(id|key\.[^{}]+)\}/gu;

/**
 * Where a link may go: a path on the host's own site (one "/", then not a second "/" or "\",
 * which a browser reads as another host), or an http(s) URL whose host is written out in the
 * template. Every part an item fills in comes after it and is encoded, so no item can choose
 * where its link goes, and no link runs script (`javascript:`) or carries inline data (`data:`).
 */
const SAFE_START = /^(?:\/(?![/\\])|https?:\/\/[^/\\?#{}\s@]+(?:[/?#]|$))/iu;

/** A path on the host's own site: one "/", then not a second "/" or "\\". */
const SAME_SITE = /^\/(?![/\\])/u;

/**
 * What the URL parser strips or reads as a break before it reads a link: whitespace and control
 * characters. Text checked with one inside is not the link a browser follows (`"/\t/evil.example"`
 * is `//evil.example`), so a template holds none.
 */
const UNWRITTEN = /[\s\p{Cc}]/u;

/**
 * What is wrong with where a link template goes, in words; none when it is right: a path on the
 * host's site or, when `offSite` (a link the host's own code writes), an http(s) URL with its
 * host written out; holding no space or control character. The one rule for every link the
 * library writes: item links (`offSite`), and a list's `href`, which editors write (same site).
 */
export function linkWhereIssues(template: string, offSite = true): string[] {
	if (UNWRITTEN.test(template))
		return [
			`${JSON.stringify(template)}: a link holds no space or control character, which a browser drops or reads as a break ("/\\t/evil.example" goes to evil.example); encode one as %20 or %09.`,
		];
	if (!offSite && !SAME_SITE.test(template))
		return [
			`"${template}": a link an editor writes is a path on this site, starting with one "/" ("/tasks/{id}").`,
		];
	if (!SAFE_START.test(template))
		return [
			`"${template}": a link is a path starting with one "/" ("/orders/{id}") or an http(s) URL with its host written out ("https://crm.example.com/o/{id}").`,
		];
	return [];
}

/**
 * What is wrong with a link template for a source with this key, in words; none when it is right.
 * A template is a path on the host's site ("/orders/{id}") or an http(s) URL with its host written
 * out ("https://crm.example.com/o/{id}"), and names only {id} and {key.<column>} of that key.
 */
export function linkTemplateIssues(template: string, key: readonly string[]): string[] {
	const issues = linkWhereIssues(template);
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
