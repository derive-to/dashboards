import type { Primitive } from "../../types/primitives";

/**
 * Where each source's items open in the host's app, by source: a path or URL template, such as
 * `{ order: "/orders/{id}" }`. `{id}` is the item's id, `{key.<column>}` one of its key's values,
 * each encoded for a URL. Plain data, so a server component, the React UI and an agent share it.
 */
export type ItemLinks = Readonly<Record<string, string>>;

/** The link to one item, or undefined when its source has no template or a part is missing. */
export function itemLink(
	links: ItemLinks | undefined,
	item: { source: string; id: string; key?: Readonly<Record<string, Primitive>> },
): string | undefined {
	const template = links?.[item.source];
	if (template === undefined) return undefined;
	let missing = false;
	const link = template.replaceAll(/\{(id|key\.[A-Za-z_]\w*)\}/gu, (_all, part: string) => {
		const value = part === "id" ? item.id : item.key?.[part.slice(4)];
		if (value === undefined || value === null) missing = true;
		return encodeURIComponent(String(value ?? ""));
	});
	return missing ? undefined : link;
}
