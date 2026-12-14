import { EngineError } from "../error/refusal";
import { resolveDimension } from "../model/member";
import type { DimensionDef, Model } from "../model/types";
import type { WireQuery } from "./types";

export type TimeDim = Extract<DimensionDef, { kind: "time" }>;

export function factTime(at: { model: Model }, source: string, dimension: string): TimeDim {
	const resolved = resolveDimension(at.model, source, dimension);
	if (resolved?.join !== undefined || resolved?.dimension.kind !== "time") {
		throw new EngineError("TIME_UNKNOWN", `"${dimension}" is not a time dimension of the fact.`);
	}
	return resolved.dimension;
}

export function queryTime(at: { model: Model }, query: WireQuery): TimeDim | undefined {
	const time = query.time;
	if (time === undefined) return undefined;
	const dim = factTime(at, query.source, time.dimension);
	if (dim.storage === "date" && time.grain === "hour") {
		throw new EngineError("GRAIN_INVALID", "A date has no hours; use day or longer.");
	}
	return dim;
}
