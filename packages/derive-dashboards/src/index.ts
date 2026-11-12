import { BASE_ERROR_CODES, type DashOptions } from "@derive-dashboards/core";
import { createHandler } from "./handler";

/**
 * Embedded dashboards for your product. Pass the model, how to read the viewer, who may see
 * what, and the connections the model reads; mount the returned handler.
 */
export function deriveDashboards<const O extends DashOptions>(options: O) {
	return { handler: createHandler(options), $ERROR_CODES: BASE_ERROR_CODES, options };
}

export { HttpError } from "./http";
export { type PostgresSourceOptions, postgresSource, type RunSql } from "./postgres-source";
export type { TileRequest, TileResult } from "./tiles";
