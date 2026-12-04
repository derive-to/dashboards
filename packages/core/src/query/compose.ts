import type { Column, JoinName, Primitive, SourceName, TenantKey } from "../types/primitives";
import type { Channel, Principal } from "../types/viewer";
import type { Op, StoredFilter, WireFilter } from "./filter";
import type { Calendar } from "./types";

/**
 * A lock restricts what a viewer reaches through a dashboard or a link. This one shape is
 * used in the document, on a link, in the composed query, in the assertion's input and in
 * the cache key.
 *
 * - `on`: the source whose rows the filter is about.
 * - `through`: which of the fact's joins to `on` decides whether a fact row is inside the
 *   lock. Needed only when the fact has several joins to `on`.
 */
export type LockEntry<F = WireFilter> = { on: SourceName; through?: JoinName; filter: F };
export type StoredLockEntry = { id: string } & LockEntry<StoredFilter>;

/** A filter the host always applies. */
export type RequiredEntry = { on: SourceName; filter: WireFilter };

export type ComposeCtx<C = unknown> = {
	principal: Principal;
	calendar: Calendar;
	/** Present when the query belongs to a dashboard. */
	dashboardId?: string;
	/** The request it runs for. */
	request: Request;
	/** The host's resolved context (`DashOptions.context`); undefined without one. */
	context: C;
};

/** The rules of composition as data. A host overrides fields, not code. */
export type CompositionPolicy = {
	/** Which scopes a widget's opt-out drops. Default: the dashboard's. */
	optOutDrops?: readonly ("dashboard" | "viewer")[];
	/** Which date range wins, first to last. */
	datePrecedence?: readonly ("widget_keep" | "viewer" | "scope" | "query")[];
	/** What to do with a scope filter the widget's members cannot take. Default: refuse. */
	unfit?: "refuse" | "drop_and_report";
	/** Its `context` is the host's resolved context, typed by `deriveDashboards` from `defineContext`. */
	required?: (ctx: ComposeCtx<never>) => readonly RequiredEntry[];
};

export const DEFAULT_COMPOSITION_POLICY = {
	optOutDrops: ["dashboard"],
	datePrecedence: ["widget_keep", "viewer", "scope", "query"],
	unfit: "refuse",
} as const satisfies CompositionPolicy;

/** A bound policy speaks about physical columns, not members. */
export type BoundPolicyFilter =
	| { all: readonly BoundPolicyFilter[] }
	| { any: readonly BoundPolicyFilter[] }
	| { not: BoundPolicyFilter }
	| { column: Column; op: Op; values: readonly Primitive[] };

/** The tenant values and the row rule that apply to one principal, per source. */
export type BoundPolicy = {
	tenant: Record<TenantKey, string>;
	channel: Channel;
	bySource: Record<SourceName, "all" | "none" | BoundPolicyFilter>;
};

/**
 * What the plan assertion checks a plan against. The runtime builds it from the store and
 * the request, never from the composed query, so a bug in composition cannot hide itself.
 */
export type AssertionContext = {
	principal: Principal;
	/** The dashboard document's entries and the link row's, concatenated. */
	expectedLocks: readonly LockEntry[];
	expectedRequired: readonly RequiredEntry[];
};
