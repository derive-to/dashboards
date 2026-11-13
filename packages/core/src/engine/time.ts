import { EngineError } from "../error/refusal";
import { resolveDimension } from "../model/member";
import type { DimensionDef } from "../model/types";
import type { WireQuery } from "../query/types";
import { formatTextTime } from "../time/instant";
import type { Span } from "../time/range";
import { firstDateFrom } from "../time/zone";
import type { Build } from "./build";
import { instantSql } from "./members";
import { type Fragment, ident, sql } from "./sql";

export type TimeDim = Extract<DimensionDef, { kind: "time" }>;

export { bucketSql } from "./bucket";
export type { Span };

export function queryTime(b: Pick<Build, "model">, query: WireQuery): TimeDim | undefined {
	const time = query.time;
	if (time === undefined) return undefined;
	const resolved = resolveDimension(b.model, query.source, time.dimension);
	if (resolved?.join !== undefined || resolved?.dimension.kind !== "time") {
		throw new EngineError(
			"TIME_UNKNOWN",
			`"${time.dimension}" is not a time dimension of the fact.`,
		);
	}
	if (resolved.dimension.storage === "date" && time.grain === "hour") {
		throw new EngineError("GRAIN_INVALID", "A date has no hours; use day or longer.");
	}
	return resolved.dimension;
}

export function rangeSql(b: Build, alias: string, dim: TimeDim, span: Span): Fragment {
	const column = ident(alias, dim.column);
	if (dim.storage === "date") {
		const zone = b.calendar.timezone;
		const [from, to] = [firstDateFrom(span.from, zone), firstDateFrom(span.to, zone)];
		return sql`${column} >= CAST(${from} AS date) AND ${column} < CAST(${to} AS date)`;
	}
	if (dim.storage === "timestamptz") {
		const [from, to] = [formatTextTime(span.from), formatTextTime(span.to)];
		return sql`${column} >= CAST(${from} AS timestamptz) AND ${column} < CAST(${to} AS timestamptz)`;
	}
	const instant = instantSql(b, alias, dim);
	return sql`${instant} >= ${span.from} AND ${instant} < ${span.to}`;
}
