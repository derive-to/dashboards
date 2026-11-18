import type { BoundPolicyFilter } from "../query/compose";
import type { BoundFilter } from "../query/filter";
import type { Column, JoinName, SourceName, TenantKey } from "../types/primitives";

/** A parent reached through a `via` join, carrying only the terms the via is about. */
export type ViaLink = {
	join: JoinName;
	on: readonly (readonly [local: Column, foreign: Column])[];
	parent: SourceRef;
};

/**
 * One conjunct a reference to a source must carry. Every reference to a source, under any
 * alias, carries the same list (rule L1), so the engine reads each source only through one
 * relation built from it.
 */
export type AccessTerm =
	| { kind: "tenant"; key: TenantKey; column: Column; value: string }
	| { kind: "tenant_via"; via: ViaLink }
	| { kind: "shared" }
	| {
			kind: "policy";
			rule: "all" | "none" | BoundPolicyFilter;
			/** "none" only because the viewer's lists are empty: readable, with no rows. */
			nothingYet?: true;
	  }
	| { kind: "policy_via"; via: ViaLink }
	| { kind: "filter"; origin: "where" | "lock" | "required"; filter: BoundFilter };

export type SourceRef = {
	source: SourceName;
	table: string;
	schema?: string;
	terms: readonly AccessTerm[];
};

/** A lock or required entry on another source, checked on each fact row (rule L2). */
export type Guard = {
	origin: "lock" | "required";
	on: SourceName;
	join: JoinName;
	filter: BoundFilter;
};

/** What the engine will read, and under which access terms. `assertPlan` checks it. */
export type AccessPlan = {
	fact: SourceName;
	refs: Readonly<Record<SourceName, SourceRef>>;
	guards: readonly Guard[];
};
