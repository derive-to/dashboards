import type { TimeStorage } from "../model/types";
import type { Calendar } from "../query/types";
import type { Primitive } from "../types/primitives";
import {
	MICROS_PER_SECOND,
	type Micros,
	parseDate,
	parseNaiveTime,
	parseTextTime,
} from "./instant";
import { resolveNaive, startOfDate } from "./zone";

function epochValue(storage: "epoch_ms" | "epoch_s", raw: Primitive): Micros | null {
	if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
	return Math.round(raw * (storage === "epoch_ms" ? 1000 : MICROS_PER_SECOND));
}

function textValue(
	storage: Exclude<TimeStorage, "epoch_ms" | "epoch_s">,
	raw: string,
	calendar: Pick<Calendar, "timezone">,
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
export function timeValue(
	storage: TimeStorage,
	raw: Primitive,
	calendar: Pick<Calendar, "timezone">,
): Micros | null {
	if (raw === null) return null;
	if (storage === "epoch_ms" || storage === "epoch_s") return epochValue(storage, raw);
	return typeof raw === "string" ? textValue(storage, raw, calendar) : null;
}
