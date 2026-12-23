import type { StandardSchemaV1 } from "../context/types";
import type { KindDefinition, KindQueries, WidgetKind } from "./types";

/**
 * A kind of widget of your own: what it is called, what its options are, what it asks for and
 * what a new one starts as. The server checks its options on every write with it
 * (`deriveDashboards({ kinds })`), and the browser draws it (`kindView`), so give both the same
 * one. The library's own kinds are made the same way (`kitKinds`).
 */
export function defineKind<
	const Name extends string,
	Schema extends StandardSchemaV1,
	const Queries extends KindQueries,
	Context = unknown,
>(
	name: Name,
	definition: KindDefinition<Schema, Queries, Context>,
): WidgetKind<Name, Schema, Queries, Context> {
	return { ...definition, name };
}
