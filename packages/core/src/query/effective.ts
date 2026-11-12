import type { BoundFilter } from "./filter";

/**
 * The conjuncts that decide what a viewer sees through one tile. `F` is a filter tree on the
 * request path, and a row predicate in the oracle, which reads visibility through this shape.
 */
export type AccessParts<F = BoundFilter> = {
	/** This row belongs to the viewer's tenant. */
	tenant: F;
	/** The row policy bound for this viewer. */
	policy: F;
	/** Every lock entry of the dashboard and of the link. */
	locks: readonly F[];
	/** The host's required filters, and the source's always-on `where`. */
	required: readonly F[];
	/** The query's own filter, with scope and picks applied, and its date range. */
	query: F;
	/** What plugins added. */
	deltas: readonly F[];
};

/**
 * The filter that runs. It is always
 *
 *     tenant AND policy AND every lock AND every required filter AND the query AND plugin additions
 *
 * so nothing a query or a plugin supplies can widen what the tenant, the policy and the locks
 * allow. `lean/Kernel/Access.lean` proves that for this exact shape, and the laws compare
 * this function with the Lean model case by case. The oracle decides every fact row through
 * it, and the engine must equal the oracle, so the engine's SQL is held to the same shape.
 */
export function effectiveFilter<F = BoundFilter>(parts: AccessParts<F>): { all: F[] } {
	return {
		all: [
			parts.tenant,
			parts.policy,
			...parts.locks,
			...parts.required,
			parts.query,
			...parts.deltas,
		],
	};
}
