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

/** A zone the runtime knows; anything else is left out rather than thrown on. */
function knownZone(zone: string | undefined): string | undefined {
	if (zone === undefined) return undefined;
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0);
		return zone;
	} catch {
		return undefined;
	}
}

/** A viewer's own zone, where the host counts days in each viewer's zone and theirs is known. */
const viewerZoneOf = (options: DashOptions, principal?: Principal | null) =>
	options.time?.viewerZone === true && principal?.channel === "user"
		? knownZone(principal.viewer.timezone)
		: undefined;

/**
 * The request's calendar: the dashboard's zone, then the host's, then UTC, so everyone who
 * opens a dashboard counts the same days. Only where the host sets `time.viewerZone` does a
 * viewer's own zone come before the host's.
 */
export function calendarOf(
	options: DashOptions,
	doc?: Doc,
	principal?: Principal | null,
): Calendar {
	const { time } = options;
	return {
		timezone: doc?.scope.timezone ?? viewerZoneOf(options, principal) ?? time?.timezone ?? "UTC",
		weekStart: time?.weekStart ?? 1,
		fiscalYearStartMonth: time?.fiscalYearStartMonth ?? 1,
	};
}
