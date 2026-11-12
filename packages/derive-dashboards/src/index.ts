import { BASE_ERROR_CODES, type DashOptions, type SourceName } from "@derive-dashboards/core";
import { createCache } from "./cache";
import { createHandler } from "./handler";

/**
 * Embedded dashboards for your product. Pass the model, how to read the viewer, who may see
 * what, and the connections the model reads; mount the returned handler.
 */
export function deriveDashboards<const O extends DashOptions>(options: O) {
	const rt = { options, cache: createCache(options) };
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
