import type { QueryRefusalCode } from "../error/codes";
import type { Model, SourceDef } from "../model/types";
import type { LockEntry } from "../query/compose";
import type { BoundFilter } from "../query/filter";
import type { Calendar, WireQuery } from "../query/types";
import type { Moment } from "../time/temporal";
import type { Column, Primitive, SourceName } from "../types/primitives";
import type { Principal } from "../types/viewer";

export type { Unread } from "../value/stored";

/** One stored row of a source's table, by physical column. */
export type DataRow = Readonly<Record<Column, Primitive>>;

/** A row together with the source it belongs to. */
export type SourceRow = { source: SourceName; data: DataRow };

/** Everything the oracle needs to answer one query. Plain data in, a result out. */
export type OracleInput = {
	model: Model;
	data: Readonly<Record<SourceName, readonly DataRow[]>>;
	query: WireQuery;
	principal: Principal;
	/** Every lock entry of the dashboard and of the link, already bound. */
	locks?: readonly LockEntry<BoundFilter>[];
	/** The host's required filters, already bound. */
	required?: readonly { on: SourceName; filter: BoundFilter }[];
	/** The request's now: a `Date` or a Temporal `Instant`. */
	now: Moment;
	/** The request's zone, week start and fiscal year: the dashboard's, or a viewer's lens. */
	calendar: Calendar;
};

export class OracleError extends Error {
	readonly code: QueryRefusalCode | "NUMERIC_STORAGE" | "PLAN_ASSERTION" | "QUERY_INVALID";
	constructor(code: OracleError["code"], message: string) {
		super(message);
		this.name = "OracleError";
		this.code = code;
	}
}

export function sourceOf(model: Model, name: SourceName): SourceDef {
	const source = model.sources[name];
	if (source === undefined)
		throw new OracleError("SOURCE_UNKNOWN", `There is no source "${name}".`);
	return source;
}

function rowsOf(input: OracleInput, name: SourceName): readonly SourceRow[] {
	return (input.data[name] ?? []).map((data) => ({ source: name, data }));
}

/** The rows of `to` that a row reaches through a join: every `on` pair equal and not null. */
export function joined(input: OracleInput, row: SourceRow, joinName: string): SourceRow[] {
	const join = sourceOf(input.model, row.source).joins?.[joinName];
	if (join === undefined) throw new OracleError("JOIN_UNKNOWN", `There is no join "${joinName}".`);
	return rowsOf(input, join.to).filter((target) =>
		join.on.every(([local, foreign]) => {
			const value = row.data[local] ?? null;
			return value !== null && value === (target.data[foreign] ?? null);
		}),
	);
}
