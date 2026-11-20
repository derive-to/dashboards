import type { Doc, Scope, Widget } from "../document/types";
import type { DimensionId, MeasureId, OwnDimensionId, SourceNameOf } from "../model/define";
import type { Model } from "../model/types";
import type { Leaf, NodeId, StoredFilter } from "../query/filter";
import type { Control, DimensionCut, EntryId, StoredQuery } from "../query/types";
import type { JoinName } from "./primitives";

// A dashboard document typed by its model: each query names a source of the model and only
// that source's measures and dimensions, a filter control names a dimension, and each widget's
// kind is one a renderer draws. A misspelt kind, source or member does not compile. A stored
// document (from the database, or typed as the wide `Doc`) is checked when it is read instead.

/**
 * The kinds the library's renderers draw: React's own (number, table, list) and the chart
 * kits' (line, bar, area, multiples, heatmap, funnel). A host's own renderers add theirs with
 * `deriveDashboards({ widgetKinds })`.
 */
export const LIBRARY_WIDGET_KINDS = [
	"number",
	"table",
	"list",
	"line",
	"bar",
	"area",
	"multiples",
	"heatmap",
	"funnel",
] as const;

export type LibraryWidgetKind = (typeof LIBRARY_WIDGET_KINDS)[number];

/** A stored filter whose leaves name only dimensions source `S` can reach. */
export type StoredFilterFor<M extends Model, S extends SourceNameOf<M>> = { id: NodeId } & (
	| { all: readonly StoredFilterFor<M, S>[] }
	| { any: readonly StoredFilterFor<M, S>[] }
	| { not: StoredFilterFor<M, S> }
	| Leaf<DimensionId<M, S>>
	| { some: { join: JoinName; where: StoredFilter } }
	| { none: { join: JoinName; where: StoredFilter } }
);

/** A stored query on one source of the model, naming only that source's members. */
export type StoredQueryFor<M extends Model> = {
	[S in SourceNameOf<M>]: Omit<
		StoredQuery,
		"source" | "measures" | "dimensions" | "time" | "filters"
	> & {
		source: S;
		measures: readonly {
			id: EntryId;
			measure: MeasureId<M, S>;
			filter?: StoredFilterFor<M, S>;
			label?: string;
		}[];
		dimensions?: readonly ({ id: EntryId; member: DimensionId<M, S> } & DimensionCut<EntryId>)[];
		time?: Omit<NonNullable<StoredQuery["time"]>, "dimension"> & {
			dimension: OwnDimensionId<M, S>;
		};
		filters?: StoredFilterFor<M, S>;
	};
}[SourceNameOf<M>];

/** A widget whose kind is one of `K` and whose queries are typed by the model. */
export type WidgetFor<M extends Model, K extends string> = Omit<Widget, "kind" | "queries"> & {
	kind: K;
	queries: Record<string, StoredQueryFor<M>>;
};

/** A control; a filter control names a dimension of the model. */
type ControlFor<M extends Model> = Control extends infer C
	? C extends { kind: "filter" }
		? Omit<C, "member"> & { member: DimensionId<M> }
		: C
	: never;

/** A document typed by the model, its widgets drawn by the kinds in `K`. */
export type TypedDoc<M extends Model, K extends string> = Omit<
	Doc,
	"widgets" | "controls" | "scope"
> & {
	widgets: Record<string, WidgetFor<M, K>>;
	controls: readonly ControlFor<M>[];
	scope: Omit<Scope, "bySource"> & {
		bySource: { readonly [S in SourceNameOf<M>]?: StoredFilterFor<M, S> };
	};
};

/**
 * A dashboard document for the model `M`, its widgets of the library's kinds or of `K`. With
 * no model (the wide `Model`), any document: it is checked when the server starts.
 */
export type DashboardDoc<M extends Model = Model, K extends string = never> = Model extends M
	? Doc
	: TypedDoc<M, LibraryWidgetKind | K>;

/** A dashboard defined in code, with a stable key and stable widget and control ids. */
export type CodeDashboard<M extends Model = Model, K extends string = never> = {
	key: string;
	document: DashboardDoc<M, K>;
};

/**
 * A dashboard document typed by the model, so a misspelt source, member or widget kind does
 * not compile. Kinds besides the library's are named as the second type argument:
 * `defineDashboard<typeof model, "gauge">(model, {...})`.
 */
export function defineDashboard<M extends Model, K extends string = never>(
	_model: M,
	document: DashboardDoc<M, NoInfer<K>>,
): DashboardDoc<M, K> {
	return document;
}
