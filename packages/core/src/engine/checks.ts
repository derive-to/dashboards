import { EngineError } from "../error/refusal";
import { tenantKeys, untiedSource } from "../model/defaults";
import type { WireQuery } from "../query/types";
import { quantumMicros } from "../time/instant";
import { resolveRange, type Span } from "../time/range";
import { isZone, momentMicros } from "../time/temporal";
import { principalTenant } from "../types/viewer";
import type { EngineInput } from "./types";

/** A request is refused before any SQL when its tenant or calendar is not valid. */
export function check(input: EngineInput): void {
	const untied = untiedSource(input.model);
	if (untied !== undefined)
		throw new EngineError(
			"PLAN_ASSERTION",
			`"${untied}" is not tied to the model's tenant keys, so no query reads the model. Check it with defineModel.`,
		);
	const values = principalTenant(input.principal);
	const missing = tenantKeys(input.model).find((key) => (values[key] ?? "") === "");
	if (missing !== undefined) {
		throw new EngineError(
			"TENANT_MISSING",
			`The request has no value for the tenant key "${missing}": viewer() must return it in the viewer's tenant.`,
		);
	}
	const { timezone, weekStart, fiscalYearStartMonth: month } = input.calendar;
	if (!isZone(timezone)) {
		throw new EngineError("ZONE_UNKNOWN", `"${timezone}" is not a known time zone.`);
	}
	if (![0, 1, 6].includes(weekStart) || !Number.isInteger(month) || month < 1 || month > 12) {
		throw new EngineError(
			"CALENDAR_INVALID",
			"A calendar's week starts on day 0, 1 or 6 and its fiscal year on month 1 to 12.",
		);
	}
}

export function spanOf(input: EngineInput, query: WireQuery): Span | undefined {
	if (query.time === undefined) return undefined;
	const quantum = quantumMicros(input.quantumSeconds);
	const span = resolveRange(query.time.range, momentMicros(input.now), input.calendar, quantum);
	if (span === undefined) throw new EngineError("RANGE_INVALID", "The date range is not valid.");
	return span;
}
