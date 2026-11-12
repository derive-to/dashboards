import { resolveDimension } from "../model/member";
import type { DimensionDef, TimeStorage } from "../model/types";
import type { Calendar } from "../query/types";
import { bucketLabel } from "../time/bucket";
import {
	MICROS_PER_SECOND,
	type Micros,
	parseDate,
	parseNaiveTime,
	parseTextTime,
} from "../time/instant";
import { resolveNaive, startOfDate } from "../time/zone";
import type { Primitive } from "../types/primitives";
import { OracleError, type OracleInput, type SourceRow } from "./data";

function epochValue(storage: "epoch_ms" | "epoch_s", raw: Primitive): Micros | null {
	if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
	return Math.round(raw * (storage === "epoch_ms" ? 1000 : MICROS_PER_SECOND));
}

function textValue(
	storage: Exclude<TimeStorage, "epoch_ms" | "epoch_s">,
	raw: string,
	calendar: Calendar,
): Micros | null {
	if (storage === "date") {
		const date = parseDate(raw);
		return date === undefined ? null : startOfDate(date, calendar.timezone);
	}
	if (typeof storage === "object" && "timestamp" in storage) {
		const naive = parseNaiveTime(raw);
		return naive === undefined ? null : resolveNaive(naive, storage.timestamp);
	}
	return parseTextTime(raw) ?? null;
}

/**
 * The instant a stored time value means, by its declared storage. A date is its first instant
 * in the request's zone, so it buckets as its own date in any zone. A value that does not parse,
 * or a naive time its column's rule excludes, is null: excluded and counted, never guessed.
 */
export function timeValue(storage: TimeStorage, raw: Primitive, calendar: Calendar): Micros | null {
	if (raw === null) return null;
	if (storage === "epoch_ms" || storage === "epoch_s") return epochValue(storage, raw);
	return typeof raw === "string" ? textValue(storage, raw, calendar) : null;
}

/** The query's time dimension: an own time dimension of the fact source, or refused. */
function queryTime(input: OracleInput): Extract<DimensionDef, { kind: "time" }> | undefined {
	const time = input.query.time;
	if (time === undefined) return undefined;
	const resolved = resolveDimension(input.model, input.query.source, time.dimension);
	if (resolved?.join !== undefined || resolved?.dimension.kind !== "time") {
		throw new OracleError(
			"TIME_UNKNOWN",
			`"${time.dimension}" is not a time dimension of the fact.`,
		);
	}
	if (resolved.dimension.storage === "date" && time.grain === "hour") {
		throw new OracleError("GRAIN_INVALID", "A date has no hours; use day or longer.");
	}
	return resolved.dimension;
}

/** The instant a fact row is placed at by the query's time dimension, or null. */
export function rowInstant(input: OracleInput, row: SourceRow): Micros | null {
	const dimension = queryTime(input);
	if (dimension === undefined) return null;
	return timeValue(dimension.storage, row.data[dimension.column] ?? null, input.calendar);
}

/** The bucket label of a fact row under the query's grain, or null without one. */
export function bucketOf(input: OracleInput, row: SourceRow): Primitive {
	const grain = input.query.time?.grain;
	const instant = rowInstant(input, row);
	if (grain === undefined || instant === null) return null;
	return bucketLabel(instant, grain, input.calendar);
}
