import type { ApiError } from "@derive-dashboards/core";

/** A refusal from the handler, with its code. */
export class DashboardsError extends Error {
	readonly code: string;
	readonly status: number;
	constructor(status: number, error: ApiError) {
		super(error.message);
		this.name = "DashboardsError";
		this.code = error.code;
		this.status = status;
	}
}
