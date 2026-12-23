import type { StandardSchemaV1 } from "../context/types";
import type { SharedDisplay } from "../document/display";
import type { Scope, TabId } from "../document/types";
import type { StoredQuery } from "../query/types";

/** Whether a kind can be drawn without a query of its own naming. */
export type QueryNeed = "required" | "optional";

/** The queries a kind asks, each by a name of its own; `{}` asks for no data. */
export type KindQueries = Readonly<Record<string, QueryNeed>>;

/** A size on the grid, in its units (12 columns wide). */
export type KindSize = { w: number; h: number };

/** The options every widget takes, whatever draws it: the frame's own, never in a kind's schema. */
export type FrameOptions = SharedDisplay;

/** Where a new widget goes, for what it starts as: the dashboard's scope, the tab, the host's context. */
export type StartAt<Context = unknown> = { scope: Scope; tab: TabId; context: Context };

/** What a new widget of a kind starts as. */
export type KindStart<Input, Queries extends KindQueries> = {
	title?: string;
	options: Input;
	size: KindSize;
	queries?: { readonly [Slot in keyof Queries]?: StoredQuery };
};

/**
 * What adding one opens: the query builder, the kind's own `Editor` as a page, or nothing (it
 * is put on the tab and edited there). `offered: false` leaves it out of the Add panel, and it
 * is still drawn where a dashboard has one.
 */
export type KindAdd = {
	opens?: "builder" | "page" | "nothing";
	group?: string;
	offered?: boolean;
};

/** What `defineKind` is given: a component of a dashboard, with no React in it. */
export type KindDefinition<
	Schema extends StandardSchemaV1 = StandardSchemaV1,
	Queries extends KindQueries = KindQueries,
	Context = unknown,
> = {
	/** What a person calls it, in the Add panel. */
	label: string;
	/** Whether a widget of it must have a title; it must unless this says it is optional. */
	title?: QueryNeed;
	/**
	 * What its options are, as any Standard Schema (zod, valibot, arktype). It answers at once:
	 * a schema that answers later is refused, since a write waits for nothing but its database.
	 * They are an object: a list or a single value goes under a key of it.
	 */
	options: Schema;
	queries: Queries;
	add?: KindAdd;
	/** The smallest it reads at. It can be made no smaller. */
	smallest?: KindSize;
	start(at: StartAt<Context>): KindStart<StandardInput<Schema>, Queries>;
	/**
	 * Options saved in an older shape, as the schema now takes them. Called before every check
	 * with what is stored, whatever its age, so it returns the current shape as it is.
	 */
	upgrade?(saved: Readonly<Record<string, unknown>>): unknown;
};

/** A kind of widget: `defineKind`'s answer, the same value on the server and in the browser. */
export type WidgetKind<
	Name extends string = string,
	Schema extends StandardSchemaV1 = StandardSchemaV1,
	Queries extends KindQueries = KindQueries,
	Context = never,
> = KindDefinition<Schema, Queries, Context> & { readonly name: Name };

type TypesOf<Schema> =
	Schema extends StandardSchemaV1<infer Input, infer Output>
		? { input: Input; output: Output }
		: never;

/** What a schema takes. */
export type StandardInput<Schema> = TypesOf<Schema>["input"];
/** What a schema gives back. */
export type StandardOutput<Schema> = TypesOf<Schema>["output"];

/** A kind's options as its Tile and Editor read them: checked, defaults filled in. */
export type OptionsOf<Kind> = Kind extends { options: infer Schema }
	? StandardOutput<Schema>
	: never;
/** A kind's options as they are written: what `update` takes. */
export type OptionsInputOf<Kind> = Kind extends { options: infer Schema }
	? StandardInput<Schema>
	: never;
/** A kind's queries, by name. */
export type QueriesOf<Kind> = Kind extends { queries: infer Queries extends KindQueries }
	? Queries
	: never;
