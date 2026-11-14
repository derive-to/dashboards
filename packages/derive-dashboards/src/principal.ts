import type { DashOptions, Principal, Viewer } from "@derive-to/dashboards-core";
import { HttpError } from "./http";

/**
 * The signed-in viewer, its tenant narrowed to the model's keys: what the store and the cache
 * scope by is exactly what queries are scoped by, and `{}` in an app of one tenant.
 */
export async function principalOf(
	options: DashOptions,
	request: Request,
	given?: Viewer,
): Promise<Principal | null> {
	const viewer = given ?? (await options.viewer(request));
	if (viewer === null) return null;
	const values = viewer.tenant ?? {};
	const tenant = Object.fromEntries(
		(options.model.tenant?.keys ?? []).flatMap((k) => {
			const value = values[k] ?? "";
			return value === "" ? [] : [[k, value] as const];
		}),
	);
	return { channel: "user", viewer: { ...viewer, tenant } };
}

/** With tenant keys, a viewer without a value for each reads and writes nothing, stored or not. */
export function checkTenant(
	options: DashOptions,
	principal: Principal & { channel: "user" },
): void {
	const missing = (options.model.tenant?.keys ?? []).find(
		(k) => (principal.viewer.tenant?.[k] ?? "") === "",
	);
	if (missing !== undefined)
		throw new HttpError(
			403,
			"TENANT_MISSING",
			`The viewer has no value for the tenant key "${missing}": viewer() must return it in the viewer's tenant.`,
		);
}
