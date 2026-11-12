import { sha256 } from "../cache";

/**
 * One column for a composite tenant: SHA-256 over the keys sorted by name, each key and value
 * length-prefixed, so no two tenants share a hash by how their parts happen to concatenate.
 * Lookups compare the stored tenant JSON as well, so a collision could never cross tenants.
 */
export function tenantHash(tenant: Record<string, string>): Promise<string> {
	const parts = Object.keys(tenant)
		.toSorted()
		.map((key) => {
			const value = tenant[key] ?? "";
			return `${key.length}:${key}${value.length}:${value}`;
		});
	return sha256(parts.join(""));
}

/** Whether a stored tenant column is exactly this tenant: the same keys, the same values. */
export function sameTenant(stored: unknown, tenant: Record<string, string>): boolean {
	if (typeof stored !== "object" || stored === null) return false;
	const entries = Object.entries(stored);
	return (
		entries.length === Object.keys(tenant).length && entries.every(([k, v]) => tenant[k] === v)
	);
}

/** A stored tenant column as a tenant: its string values only. */
export function tenantOf(stored: unknown): Record<string, string> {
	if (typeof stored !== "object" || stored === null) return {};
	return Object.fromEntries(
		Object.entries(stored).filter((e): e is [string, string] => typeof e[1] === "string"),
	);
}
