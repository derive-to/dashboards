import type { Calendar, DashOptions, Doc, Principal, Viewer } from "@derive-to/dashboards-core";
import { HttpError } from "./http";

/** The signed-in viewer a request runs as; anything else is a 401. */
export function userOf(principal: Principal | null): Principal & { viewer: Viewer } {
	if (principal?.channel !== "user") throw new HttpError(401, "UNAUTHORIZED", "Sign in first.");
	return principal;
}

/** The request's one `now`: the host's clock, which tests and samples pin. */
export function nowOf(options: DashOptions): Date {
	return options.now?.() ?? new Date();
}

/** The request's calendar: the dashboard's zone, then the host's, then UTC. */
export function calendarOf(options: DashOptions, doc?: Doc): Calendar {
	return {
		timezone: doc?.scope.timezone ?? options.time?.timezone ?? "UTC",
		weekStart: options.time?.weekStart ?? 1,
		fiscalYearStartMonth: options.time?.fiscalYearStartMonth ?? 1,
	};
}
