import type { BoundFilter } from "./filter";

/** The bound filters that decide what a viewer sees through one tile. */
export type AccessParts = {
	/** This row belongs to the viewer's tenant. */
	tenant: BoundFilter;
	/** The row policy bound for this viewer. */
	policy: BoundFilter;
	/** Every lock entry of the dashboard and of the link. */
	locks: readonly BoundFilter[];
	/** The host's required filters. */
	required: readonly BoundFilter[];
	/** The query's own filter, with scope and picks applied. */
	query: BoundFilter;
	/** What plugins added. */
	deltas: readonly BoundFilter[];
};

/**
 * The filter that runs. It is always
 *
 *     tenant AND policy AND every lock AND every required filter AND the query AND plugin additions
 *
 * so nothing a query or a plugin supplies can widen what the tenant, the policy and the locks
 * allow. `lean/Kernel/Access.lean` proves that for this exact shape, and the laws compare
 * this function with the Lean model case by case.
 */
export function effectiveFilter(parts: AccessParts): BoundFilter {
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
