import type { TenantKey } from "../types/primitives";
import type { Model, PolicyBinding, SourceDef, TenantBinding } from "./types";

// Tenancy and row policy are opt-in. A model with no tenant keys is one tenant: its sources
// are shared. A source with no policy shows every row. Once a model has tenant keys, each
// source must say how it is tied to them: validation refuses one that does not, the engine and
// the oracle refuse a request on such a model, and the plan check restates the rule itself.

/** The model's tenant keys; none for a model of one tenant. */
export function tenantKeys(model: {
	tenant?: { keys: readonly TenantKey[] };
}): readonly TenantKey[] {
	return model.tenant?.keys ?? [];
}

type Keyed = Parameters<typeof tenantKeys>[0];
type Values = Readonly<Record<string, string>>;

/**
 * A record's own entry for a tenant key: every read of a viewer's tenant or a source's tenant
 * columns goes through it, so a key named `toString` or `valueOf` is never the inherited function.
 */
export const tenantEntry = (record: Values, key: string): string | undefined =>
	Object.hasOwn(record, key) ? record[key] : undefined;

/**
 * A viewer's tenant narrowed to the model's keys that have a value. The one place an empty
 * value counts as missing: `{ org: "" }` is no org, so it reads and writes nothing.
 */
export const tenantValues = (model: Keyed, values: Values): Record<string, string> =>
	Object.fromEntries(
		tenantKeys(model).flatMap((key) => {
			const value = tenantEntry(values, key) ?? "";
			return value === "" ? [] : [[key, value] as const];
		}),
	);

/** The first of the model's tenant keys with no value (`tenantValues`); none when all have one. */
export const missingTenantKey = (model: Keyed, values: Values): TenantKey | undefined => {
	const present = tenantValues(model, values);
	return tenantKeys(model).find((key) => tenantEntry(present, key) === undefined);
};

/** The first source a model with tenant keys leaves untied to them; none when the model is sound. */
export function untiedSource(model: Model): string | undefined {
	if (tenantKeys(model).length === 0) return undefined;
	return Object.entries(model.sources).find(([, def]) => def.tenant === undefined)?.[0];
}

/**
 * How a source is tied to a tenant: as declared, else shared in a model of one tenant. A model
 * with tenant keys and a source tied to none is never read: it throws.
 */
export function tenantBinding(model: Model, def: SourceDef): TenantBinding {
	if (def.tenant !== undefined) return def.tenant;
	if (tenantKeys(model).length === 0) return { shared: true };
	throw new TypeError(
		"The model has tenant keys and a source tied to none of them. Check it with defineModel.",
	);
}

/** A source's row policy: as declared, else every row. */
export function policyBinding(def: SourceDef): PolicyBinding {
	return def.policy ?? "all";
}
