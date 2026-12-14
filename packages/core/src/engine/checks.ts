import { EngineError } from "../error/refusal";
import { missingTenantKey, untiedSource } from "../model/defaults";
import type { WireQuery } from "../query/types";
import { comparisonSpan } from "../time/compare";
import { requestInstant, resolveRange, type Span } from "../time/range";
import { isZone } from "../time/temporal";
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
	const missing = missingTenantKey(input.model, principalTenant(input.principal));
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
	const now = requestInstant(input.now, input.quantumSeconds);
	const span = resolveRange(query.time.range, now, input.calendar);
	if (span === undefined) throw new EngineError("RANGE_INVALID", "The date range is not valid.");
	return span;
}

/** A value contributes once if it falls in either period, never in the gap between them. */
export function answerSpans(input: EngineInput, query: WireQuery): [Span | undefined, Span?] {
	const span = spanOf(input, query);
	return span === undefined || query.time?.compare === undefined
		? [span]
		: [span, comparisonSpan(query.time, span, input.calendar)];
}
