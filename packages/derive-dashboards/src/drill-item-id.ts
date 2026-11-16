import {
	canonical,
	type DrillItem,
	itemLink,
	type Model,
	type Primitive,
	principalTenant,
} from "@derive-to/dashboards-core";
import { mac } from "./cursor-seal";
import type { Opened } from "./drill-open";

/**
 * Whether items of a source carry their key: not when the model hides it (`records.key: "hide"`),
 * nor when a sensitive or hidden field reads one of its columns. A key never shows as a column.
 */
export function keyHidden(model: Model, source: string): boolean {
	const def = model.sources[source];
	if (def === undefined || def.records?.key === "hide") return true;
	// The host's own fields only: a drill's `dd_` fields (a hidden key to look rows up by) are
	// never the host keeping a column back.
	const kept = Object.entries(def.dimensions)
		.filter(([name, d]) => !name.startsWith("dd_") && (d.sensitive === true || d.hidden === true))
		.map(([, d]) => d);
	return def.key.some((column) => kept.some((d) => "column" in d && d.column === column));
}

/**
 * An item's stable id: its key's value (its values as JSON, for a key of more than one column),
 * or, when the key is hidden, an HMAC of it under the server's key, bound to the tenant: stable,
 * opaque, and not reversible by enumerating keys.
 */
export async function itemId(
	o: Opened,
	source: string,
	key: readonly Primitive[],
	hide: boolean,
): Promise<string> {
	if (hide)
		return mac(
			await o.x.rt.macKey,
			canonical({ tenant: principalTenant(o.scope.principal), source, key: [...key] }),
		);
	return key.length === 1 ? String(key[0]) : JSON.stringify(key);
}

/** An item with its link from the server's `itemLinks`; a hidden key never builds one. */
export function linked(o: Opened, item: DrillItem): DrillItem {
	const link = item.key === undefined ? undefined : itemLink(o.x.rt.options.itemLinks, item);
	return link === undefined ? item : { ...item, link };
}
