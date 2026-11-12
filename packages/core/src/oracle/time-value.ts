import type { TimeStorage } from "../model/types";
import { bucketLabel } from "../time/bucket";
import {
	MICROS_PER_DAY,
	MICROS_PER_SECOND,
	type Micros,
	parseDate,
	parseTextTime,
} from "../time/instant";
import type { Primitive } from "../types/primitives";
import { OracleError, type OracleInput, type SourceRow, sourceOf } from "./data";

function epochValue(storage: "epoch_ms" | "epoch_s", raw: Primitive): Micros | null {
	if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
	return Math.round(raw * (storage === "epoch_ms" ? 1000 : MICROS_PER_SECOND));
}

function textValue(
	storage: Exclude<TimeStorage, "epoch_ms" | "epoch_s">,
	raw: string,
): Micros | null {
	if (storage === "date") {
		const days = parseDate(raw);
		return days === undefined ? null : days * MICROS_PER_DAY;
	}
	if (typeof storage === "object" && "timestamp" in storage) {
		throw new OracleError(
			"TIME_STORAGE_UNSUPPORTED",
			"Naive timestamps need zone rules the oracle does not have yet.",
		);
	}
	return parseTextTime(raw) ?? null;
}

/**
 * The instant a stored time value means, by its declared storage. A value that does not
 * parse is null: it is excluded and counted, never guessed.
 */
export function timeValue(storage: TimeStorage, raw: Primitive): Micros | null {
	if (raw === null) return null;
	if (storage === "epoch_ms" || storage === "epoch_s") return epochValue(storage, raw);
	return typeof raw === "string" ? textValue(storage, raw) : null;
}

/** The bucket label of a fact row under the query's grain, or null without one. */
export function bucketOf(input: OracleInput, row: SourceRow): Primitive {
	const time = input.query.time;
	if (time?.grain === undefined) return null;
	const dim = sourceOf(input.model, row.source).dimensions[time.dimension.split(".")[1] ?? ""];
	if (dim?.kind !== "time") return null;
	const instant = timeValue(dim.storage, row.data[dim.column] ?? null);
	const { calendar, offsetAt } = input.clock;
	return instant === null ? null : bucketLabel(instant, time.grain, calendar, offsetAt);
}
