import {
	type DashOptions,
	missingTenantKey,
	type Principal,
	tenantValues,
	type Viewer,
} from "@derive-to/dashboards-core";
import { viewerSchema } from "@derive-to/dashboards-core/schema";
import { HttpError } from "./http";

const invalid = (message: string) => new HttpError(500, "VIEWER_INVALID", message);

/** What `viewer()` returned, checked: a viewer, or null for nobody; any other shape is refused by the field. */
function checked(value: unknown): Viewer | null {
	if (value === null) return null;
	if (typeof value !== "object")
		throw invalid(
			`viewer() returned ${value === undefined ? "undefined" : `a ${typeof value}`}: return the viewer, { id, tenant }, or null when no one is signed in.`,
		);
	const parsed = viewerSchema.safeParse(value);
	if (parsed.success) return parsed.data;
	const problems = parsed.error.issues.map((issue) =>
		issue.path.length === 0 ? issue.message : `${issue.path.join(".")}: ${issue.message}`,
	);
	throw invalid(`viewer() returned a viewer the server cannot read. ${problems.join(" ")}`);
}

/**
 * The signed-in viewer, its tenant narrowed to the model's keys: what the store and the cache
 * scope by is exactly what queries are scoped by, and `{}` in an app of one tenant.
 */
export async function principalOf(
	options: DashOptions,
	request: Request,
	given?: Viewer | null,
): Promise<Principal | null> {
	// A viewer the host gave (or `null`, none) is taken as it is; `viewer()` is asked otherwise.
	const viewer = checked(given === undefined ? await options.viewer(request) : given);
	if (viewer === null) return null;
	const tenant = tenantValues(options.model, viewer.tenant ?? {});
	return { channel: "user", viewer: { ...viewer, tenant } };
}

/** With tenant keys, a viewer without a value for each reads and writes nothing, stored or not. */
export function checkTenant(
	options: DashOptions,
	principal: Principal & { channel: "user" },
): void {
	const missing = missingTenantKey(options.model, principal.viewer.tenant ?? {});
	if (missing !== undefined)
		throw new HttpError(
			403,
			"TENANT_MISSING",
			`The viewer has no value for the tenant key "${missing}": viewer() must return it in the viewer's tenant.`,
		);
}
