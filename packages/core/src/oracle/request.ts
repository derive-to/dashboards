import type { Calendar } from "../query/types";
import { isZone } from "../time/temporal";
import { principalTenant } from "../types/viewer";
import { OracleError, type OracleInput } from "./data";

/** A calendar from the host is checked like any input: an unknown zone or month is refused. */
function checkCalendar(calendar: Calendar): void {
	if (!isZone(calendar.timezone)) {
		throw new OracleError("ZONE_UNKNOWN", `"${calendar.timezone}" is not a known time zone.`);
	}
	const month = calendar.fiscalYearStartMonth;
	const weekOk = ([0, 1, 6] as const).includes(calendar.weekStart);
	if (!weekOk || !Number.isInteger(month) || month < 1 || month > 12) {
		throw new OracleError(
			"CALENDAR_INVALID",
			"A calendar's week starts on day 0, 1 or 6 and its fiscal year on month 1 to 12.",
		);
	}
}

function checkTenant(input: OracleInput): void {
	const values = principalTenant(input.principal);
	const missing = input.model.tenant.keys.find((key) => (values[key] ?? "") === "");
	if (missing !== undefined) {
		throw new OracleError("TENANT_MISSING", `The request has no value for "${missing}".`);
	}
}

/** Refuses a request the engine would refuse before planning: a missing tenant, a bad calendar. */
export function checkRequest(input: OracleInput): void {
	checkTenant(input);
	checkCalendar(input.calendar);
}
