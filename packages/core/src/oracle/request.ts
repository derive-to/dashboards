import { tenantKeys, untiedSource } from "../model/defaults";
import { decimalColumns } from "../model/storage";
import type { Calendar } from "../query/types";
import { isZone } from "../time/temporal";
import { principalTenant } from "../types/viewer";
import { OracleError, type OracleInput, type SourceRow } from "./data";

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
	const untied = untiedSource(input.model);
	if (untied !== undefined)
		throw new OracleError(
			"PLAN_ASSERTION",
			`"${untied}" is not tied to the model's tenant keys, so no query reads the model. Check it with defineModel.`,
		);
	const values = principalTenant(input.principal);
	const missing = tenantKeys(input.model).find((key) => (values[key] ?? "") === "");
	if (missing !== undefined) {
		throw new OracleError(
			"TENANT_MISSING",
			`The request has no value for the tenant key "${missing}": viewer() must return it in the viewer's tenant.`,
		);
	}
}

/** Refuses a request the engine would refuse before planning: a missing tenant, a bad calendar. */
export function checkRequest(input: OracleInput): void {
	checkTenant(input);
	checkCalendar(input.calendar);
}

const notFinite = (value: unknown) =>
	value === "NaN" || (typeof value === "number" && !Number.isFinite(value));

/**
 * Refuses when a `decimal` column an exact measure reads holds NaN in any row the query
 * aggregates, whichever group it falls in. Rows the viewer cannot reach are never checked.
 */
export function checkStorage(input: OracleInput, rows: readonly SourceRow[]): void {
	const columns = decimalColumns(input.model, input.query);
	const bad = columns.find((column) => rows.some((row) => notFinite(row.data[column])));
	if (bad !== undefined) {
		throw new OracleError(
			"NUMERIC_STORAGE",
			`The column "${bad}" holds NaN, which is not an exact number.`,
		);
	}
}
