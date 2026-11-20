import type { Cell, DrillItem, Primitive } from "@derive-to/dashboards-core";
import type { Item } from "../index";

export type { Item };

/** A source's key as an item carries it: one value per key column. */
type KeyOf<D> = D extends { key: readonly (infer C extends string)[] }
	? Record<C, Primitive>
	: Record<string, Primitive>;

/** One source's items: its name narrows `source`, and with it `key`. */
type SourceItem<K extends string, D> = {
	source: K;
	id: string;
	key?: KeyOf<D>;
	values: Record<string, Cell>;
};

/**
 * The items a server's drills list, typed from its model: one shape per source, so a check of
 * `item.source === "order"` narrows `item.key` to the order key's columns. `S` is the server
 * (what `deriveDashboards` returned); anything else reads as a plain `DrillItem`.
 */
export type ItemFor<S> = S extends { options: { model: { sources: infer Ss } } }
	? { [K in keyof Ss & string]: SourceItem<K, Ss[K]> }[keyof Ss & string]
	: DrillItem;

/**
 * An item from the server as the registered type reads it. The server sends `DrillItem`s; the
 * registered type only names their sources and keys, so the value is the same.
 */
export const asItem = (item: DrillItem): Item =>
	// The registered type describes this same value by its source; no field is added or changed.
	// Unregistered (as in this repo) `Item` is `DrillItem` and the cast does nothing; a host's
	// `Register` makes it the narrowing.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unnecessary-type-assertion
	item as unknown as Item;
