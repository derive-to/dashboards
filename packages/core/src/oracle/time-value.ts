import { resolveDimension } from "../model/member";
import type { DimensionDef } from "../model/types";
import { bucketLabel } from "../time/bucket";
import type { Micros } from "../time/instant";
import { timeValue } from "../time/stored";
import type { Primitive } from "../types/primitives";
import { OracleError, type OracleInput, type SourceRow } from "./data";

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
	if (resolved.dimension.storage === "date" && (time.grain === "hour" || time.grain === "minute")) {
		throw new OracleError("GRAIN_INVALID", "A date has no hours or minutes; use day or longer.");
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
