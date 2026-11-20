import type { Doc, LayoutItem, Scope, Tab, Widget } from "../document/types";
import type { DimensionId, MeasureId, SourceNameOf } from "../model/define";
import type { Model } from "../model/types";
import type { StoredLockEntry } from "../query/compose";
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

/** `source.dimension` for a time dimension source `S` owns: what a query's time can name. */
export type TimeDimensionId<M extends Model, S extends SourceNameOf<M> = SourceNameOf<M>> = {
	[K in S]: `${K}.${{
		[D in keyof M["sources"][K]["dimensions"] & string]: M["sources"][K]["dimensions"][D] extends {
			kind: "time";
		}
			? D
			: never;
	}[keyof M["sources"][K]["dimensions"] & string]}`;
}[S];

/** A lock entry on one source of the model, its filter naming only members that source reaches. */
export type LockFor<M extends Model> = {
	[S in SourceNameOf<M>]: Omit<StoredLockEntry, "on" | "filter"> & {
		on: S;
		filter: StoredFilterFor<M, S>;
	};
}[SourceNameOf<M>];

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
			dimension: TimeDimensionId<M, S>;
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

/** A tab whose layout places only the widgets `W`: an entry for a widget the document lacks does not compile. */
type TabFor<W extends string> = Omit<Tab, "layout"> & {
	layout: readonly (Omit<LayoutItem, "widget"> & { widget: NoInfer<W> })[];
};

/**
 * A document typed by the model, its widgets drawn by the kinds in `K`: its queries, filters,
 * time dimensions and locks name only what the model has, and its layout only its widgets `W`.
 */
export type TypedDoc<M extends Model, K extends string, W extends string = string> = Omit<
	Doc,
	"widgets" | "controls" | "scope" | "tabs"
> & {
	tabs: readonly TabFor<W>[];
	widgets: Record<W, WidgetFor<M, K>>;
	controls: readonly ControlFor<M>[];
	scope: Omit<Scope, "bySource" | "lock"> & {
		bySource: { readonly [S in SourceNameOf<M>]?: StoredFilterFor<M, S> };
		lock?: readonly LockFor<M>[];
	};
};

/**
 * A dashboard document for the model `M`, its widgets of the library's kinds or of `K`, laid
 * out by id from `W`. With no model (the wide `Model`), any document: it is checked when the
 * server starts.
 */
export type DashboardDoc<
	M extends Model = Model,
	K extends string = never,
	W extends string = string,
> = Model extends M ? Doc : TypedDoc<M, LibraryWidgetKind | K, W>;

/** A dashboard defined in code, with a stable key and stable widget and control ids. */
export type CodeDashboard<
	M extends Model = Model,
	K extends string = never,
	W extends string = string,
> = {
	key: string;
	document: DashboardDoc<M, K, W>;
};

/**
 * A dashboard document typed by the model, so a misspelt source, member, time dimension, lock
 * member, widget kind or layout entry does not compile. Kinds besides the library's are named as
 * the second type argument: `defineDashboard<typeof model, "gauge">(model, {...})` (then the
 * layout is checked when the server starts).
 */
export function defineDashboard<
	M extends Model,
	K extends string = never,
	W extends string = string,
>(_model: M, document: DashboardDoc<M, NoInfer<K>, W>): DashboardDoc<M, K> {
	return document;
}
