import type { DisplayKind, DisplayOf } from "../document/display";
import type { Display, Doc, LayoutItem, Scope, Tab, Widget } from "../document/types";
import type { DimensionId, MeasureId, SourceNameOf } from "../model/define";
import type { DimensionValueType } from "../model/member";
import type { Model } from "../model/types";
import type { StoredLockEntry } from "../query/compose";
import type { Leaf, NodeId, StoredFilter } from "../query/filter";
import type {
	Control,
	DimensionCut,
	EntryId,
	ExplicitRange,
	RelativeRange,
	StoredQuery,
	WrittenAs,
} from "../query/types";
import type { JoinName } from "./primitives";

// A dashboard document typed by its model: each query names a source of the model and only
// that source's measures and dimensions, a filter control names a dimension, and each widget's
// kind is one a renderer draws. A misspelt kind, source or member does not compile. A stored
// document (from the database, or typed as the wide `Doc`) is checked when it is read instead.

/**
 * The kinds the library's renderers draw: React's own (number, table, list) and the chart
 * kits' (line, bar, area, multiples, heatmap, funnel). A host's own renderers add theirs with
 * `deriveDashboards({ kinds })`, or `widgetKinds` for a renderer with no `defineKind`.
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
	"parts",
	"density",
	"scatter",
	"slope",
	"interval",
	"calendar",
	"chord",
	"loom",
] as const;

export type LibraryWidgetKind = (typeof LIBRARY_WIDGET_KINDS)[number];

/** A stored filter whose leaves name only dimensions source `S` can reach. */
type StoredFilterFor<M extends Model, S extends SourceNameOf<M>> = { id: NodeId } & (
	| { all: readonly StoredFilterFor<M, S>[] }
	| { any: readonly StoredFilterFor<M, S>[] }
	| { not: StoredFilterFor<M, S> }
	| Leaf<DimensionId<M, S>>
	| { some: { join: JoinName; where: StoredFilter } }
	| { none: { join: JoinName; where: StoredFilter } }
);

/** `source.dimension` for a time dimension source `S` owns: what a query's time can name. */
type TimeDimensionId<M extends Model, S extends SourceNameOf<M> = SourceNameOf<M>> = {
	[K in S]: `${K}.${{
		[D in keyof M["sources"][K]["dimensions"] & string]: M["sources"][K]["dimensions"][D] extends {
			kind: "time";
		}
			? D
			: never;
	}[keyof M["sources"][K]["dimensions"] & string]}`;
}[S];

/** A lock entry on one source of the model, its filter naming only members that source reaches. */
type LockFor<M extends Model> = {
	[S in SourceNameOf<M>]: Omit<StoredLockEntry, "on" | "filter"> & {
		on: S;
		filter: StoredFilterFor<M, S>;
	};
}[SourceNameOf<M>];

/** A relative range as it may be written: its `includeCurrent` defaults to false. */
type RelativeWritten = Omit<RelativeRange, "includeCurrent"> & { includeCurrent?: boolean };

/** A range as it may be written: a relative one's `includeCurrent` defaults to false. */
type RangeWritten = ExplicitRange | RelativeWritten;

/** A stored query on one source of the model, naming only that source's members. */
type StoredQueryFor<M extends Model> = {
	[S in SourceNameOf<M>]: Omit<
		StoredQuery,
		"source" | "measures" | "dimensions" | "time" | "filters"
	> & {
		source: S;
		measures: readonly ({
			id: EntryId;
			measure: MeasureId<M, S>;
			filter?: StoredFilterFor<M, S>;
			label?: string;
		} & WrittenAs)[];
		dimensions?: readonly ({
			id: EntryId;
			member: DimensionId<M, S>;
			label?: string;
		} & DimensionCut<EntryId>)[];
		time?: Omit<NonNullable<StoredQuery["time"]>, "dimension" | "range"> & {
			dimension: TimeDimensionId<M, S>;
			range: RangeWritten;
		};
		filters?: StoredFilterFor<M, S>;
	};
}[SourceNameOf<M>];

/**
 * A widget whose kind is one of `K` and whose queries are typed by the model. A built-in kind's
 * display takes only its own options, each of its type; a host's own kind keeps its own.
 */
type WidgetFor<M extends Model, K extends string> = K extends unknown
	? Omit<Widget, "kind" | "queries" | "display"> & {
			kind: K;
			queries: Record<string, StoredQueryFor<M>>;
			display?: K extends DisplayKind ? DisplayOf<K> : Display;
		}
	: never;

/**
 * Whether a dimension's definition holds values of type `T`, as `dimensionValueType` reads it: a
 * number, a boolean or a time as declared, an expression as its `type`, and text for the rest.
 * A definition the type checker does not know exactly may hold any.
 */
type Holds<D, T extends DimensionValueType> = T extends (
	D extends { kind: infer K extends "number" | "boolean" | "time" }
		? K
		: D extends { kind: "expr"; type: infer E }
			? E
			: "string"
)
	? true
	: false;

/** The names of the dimensions in `Dims` that hold values of type `T`. */
type NamesHolding<Dims, T extends DimensionValueType> = {
	[D in keyof Dims & string]: Holds<Dims[D], T> extends true ? D : never;
}[keyof Dims & string];

/** Each source's dimensions that hold values of type `T`, by name. */
type NamesHoldingIn<M extends Model, T extends DimensionValueType> = {
	[K in SourceNameOf<M>]: NamesHolding<M["sources"][K]["dimensions"], T>;
};

/** A dimension id of the model, own or one join away, whose dimension holds values of type `T`. */
type DimensionIdHolding<M extends Model, T extends DimensionValueType> = DimensionId<
	M,
	SourceNameOf<M>,
	NamesHoldingIn<M, T>
>;

/**
 * A filter control's fields: a dimension of the model, and the same field on other sources, each
 * holding the same type of value, so one pick narrows every one of them. The types hold each
 * field to the model and to one type of value. That each is on a source of its own they do not
 * say: a second field on a source is refused when the server starts (`CONTROL_FIELD`).
 */
type FilterFields<M extends Model> = {
	[T in DimensionValueType]: {
		member: DimensionIdHolding<M, T>;
		also?: readonly DimensionIdHolding<M, T>[];
	};
}[DimensionValueType];

/** A control as it may be written: a date range's presets and bounds may leave `includeCurrent` out, as a query's range may. */
type ControlWritten = Control extends infer C
	? C extends { kind: "date_range" }
		? Omit<C, "presets" | "min" | "max"> & {
				presets: readonly RelativeWritten[];
				min?: RangeWritten;
				max?: RangeWritten;
			}
		: C
	: never;

/**
 * A control as it may be written; a filter control names a dimension of the model, and the same
 * field on other sources.
 */
type ControlFor<M extends Model> = ControlWritten extends infer C
	? C extends { kind: "filter" }
		? Omit<C, "member" | "also"> & FilterFields<M>
		: C
	: never;

/** A tab whose layout places only the widgets `W`: an entry for a widget the document lacks does not compile. */
type TabFor<W extends string> = Omit<Tab, "layout"> & {
	layout: readonly (Omit<LayoutItem, "widget"> & { widget: NoInfer<W> })[];
};

/**
 * A document as it may be written: what has one obvious default (its spec version, one tab, no
 * controls, no scope) may be left out, and is filled in as it is read (`documentSchema`).
 */
type Written = Omit<Doc, "specVersion" | "tabs" | "widgets" | "controls" | "scope"> & {
	specVersion?: Doc["specVersion"];
};

/**
 * A document typed by the model, its widgets drawn by the kinds in `K`: its queries, filters,
 * time dimensions and locks name only what the model has, and its layout only its widgets `W`.
 */
type TypedDoc<M extends Model, K extends string, W extends string = string> = Written & {
	tabs?: readonly TabFor<W>[];
	widgets: Record<W, WidgetFor<M, K>>;
	controls?: readonly ControlFor<M>[];
	scope?: Omit<Scope, "bySource" | "lock" | "dateRange"> & {
		bySource?: { readonly [S in SourceNameOf<M>]?: StoredFilterFor<M, S> };
		dateRange?: RangeWritten;
		lock?: readonly LockFor<M>[];
	};
};

/** Any document as it may be written, with no model to type it by: what every typed one is. */
type WideDoc = Written & {
	tabs?: Doc["tabs"];
	widgets: Record<string, Omit<Widget, "queries"> & { queries: Record<string, WideQuery> }>;
	controls?: readonly ControlWritten[];
	scope?: Omit<Scope, "bySource" | "dateRange"> & {
		bySource?: Scope["bySource"];
		dateRange?: RangeWritten;
	};
};
type WideQuery = Omit<StoredQuery, "time"> & {
	// As a stored query's own `time`, which may be undefined.
	time?: (Omit<NonNullable<StoredQuery["time"]>, "range"> & { range: RangeWritten }) | undefined;
};

/**
 * A dashboard document for the model `M`, its widgets of the library's kinds or of `K`, laid
 * out by id from `W`. With no model (the wide `Model`), any document: it is checked when the
 * server starts.
 */
type DashboardDoc<
	M extends Model = Model,
	K extends string = never,
	W extends string = string,
> = Model extends M ? WideDoc : TypedDoc<M, LibraryWidgetKind | K, W>;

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
 * on the server: `defineDashboard(model, {...}, { kinds: [note] })`, or by name (`widgetKinds`).
 */
export function defineDashboard<
	M extends Model,
	const K extends string = never,
	W extends string = string,
>(
	_model: M,
	document: DashboardDoc<M, NoInfer<K>, W>,
	_kinds?: {
		widgetKinds?: readonly K[];
		kinds?: readonly { readonly name: K }[];
	},
): DashboardDoc<M, K> {
	return document;
}
