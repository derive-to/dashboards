import {
	BASE_ERROR_CODES,
	type CodeDashboard,
	type DashOptions,
	type SourceName,
} from "@derive-dashboards/core";
import { loadDocument } from "@derive-dashboards/core/schema";
import { createCache } from "./cache";
import { createHandler } from "./handler";

/**
 * Code-defined dashboards are checked when the handler is made, not when a viewer opens one: an
 * invalid document stops the server with every problem named, and a layout is repaired once.
 */
function checkedDashboards(options: DashOptions): CodeDashboard[] {
	return (options.dashboards ?? []).map((d) => {
		const loaded = loadDocument(d.document);
		if (!loaded.ok) {
			const problems = loaded.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
			throw new Error(`The dashboard "${d.key}" is not a valid document: ${problems}`);
		}
		return { key: d.key, document: loaded.doc };
	});
}

/**
 * Embedded dashboards for your product. Pass the model, how to read the viewer, who may see
 * what, and the connections the model reads; mount the returned handler.
 */
export function deriveDashboards<const O extends DashOptions>(options: O) {
	const checked = { ...options, dashboards: checkedDashboards(options) };
	const rt = { options: checked, cache: createCache(checked) };
	return {
		handler: createHandler(rt),
		api: {
			cache: {
				/**
				 * Call after a write: drops the tenant's cached answers that read any of `sources`
				 * (every source when absent). Answers already sent are not recalled.
				 */
				invalidate: async (a: {
					tenant: Record<string, string>;
					sources?: readonly SourceName[];
				}) => {
					await rt.cache?.invalidate(a.tenant, a.sources);
				},
			},
		},
		$ERROR_CODES: BASE_ERROR_CODES,
		options,
	};
}

export { memoryStorage } from "./cache";
export { HttpError } from "./http";
export { type PostgresSourceOptions, postgresSource, type RunSql } from "./postgres-source";
export { type PostgresStoreOptions, postgresStore, type RunRows } from "./postgres-store";
export { MigrationChecksumError, type MigrationReport, migrate } from "./store/migrate";
