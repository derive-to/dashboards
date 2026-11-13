import type { ApiError, RuntimeErrorCode } from "@derive-to/dashboards-core";

/**
 * A refusal's code: one of the library's, named so a `switch` over it is checked, or a
 * plugin's own.
 */
export type DashboardsErrorCode = RuntimeErrorCode | (string & Record<never, never>);

/** A refusal from the handler, with its code. */
export class DashboardsError extends Error {
	readonly code: DashboardsErrorCode;
	readonly status: number;
	constructor(status: number, error: ApiError) {
		super(error.message);
		this.name = "DashboardsError";
		this.code = error.code;
		this.status = status;
	}
}
