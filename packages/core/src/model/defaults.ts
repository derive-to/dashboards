import type { TenantKey } from "../types/primitives";
import type { PolicyBinding, SourceDef, TenantBinding } from "./types";

// Tenancy and row policy are opt-in. A model with no tenant keys is one tenant: its sources
// are shared. A source with no policy shows every row. Once a model has tenant keys, each
// source must say how it is tied to them (validation refuses one that does not).

/** The model's tenant keys; none for a model of one tenant. */
export function tenantKeys(model: {
	tenant?: { keys: readonly TenantKey[] };
}): readonly TenantKey[] {
	return model.tenant?.keys ?? [];
}

/** How a source is tied to a tenant: as declared, else shared. */
export function tenantBinding(def: SourceDef): TenantBinding {
	return def.tenant ?? { shared: true };
}

/** A source's row policy: as declared, else every row. */
export function policyBinding(def: SourceDef): PolicyBinding {
	return def.policy ?? "all";
}
