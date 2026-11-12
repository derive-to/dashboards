import { type BoundFilter, isBound } from "../query/filter";
import { inSpan, resolveRange } from "../time/range";
import { principalTenant } from "../types/viewer";
import { OracleError, type OracleInput, type SourceRow, sourceOf } from "./data";
import { readerFor, target, visible } from "./members";
import { timeValue } from "./time-value";
import { evaluateFilter } from "./tree";

type Entry = { on: string; through?: string; filter: BoundFilter };

/** The fact's join that decides a lock on another source: the named one, or the only one. */
function lockJoin(input: OracleInput, entry: Entry): string {
	if (entry.through !== undefined) return entry.through;
	const joins = Object.entries(sourceOf(input.model, input.query.source).joins ?? {});
	const toOne = joins.filter(([, j]) => j.to === entry.on && j.relationship !== "one_to_many");
	const [only, ...more] = toOne;
	if (only === undefined || more.length > 0) {
		throw new OracleError(
			"LOCK_NOT_APPLICABLE",
			`A lock on "${entry.on}" cannot be applied to "${input.query.source}".`,
		);
	}
	return only[0];
}

/**
 * A lock or required entry on another source restricts FACTS (rule L2): the fact row's join
 * key is set and the row it reaches passes the whole filter. A hidden or missing target
 * fails, whatever the filter says.
 */
function passesEntry(input: OracleInput, row: SourceRow, entry: Entry): boolean {
	if (entry.on === row.source) return true;
	const reached = target(input, row, lockJoin(input, entry));
	return reached !== undefined && evaluateFilter(entry.filter, reached, readerFor(input));
}

function inRange(input: OracleInput, row: SourceRow): boolean {
	const time = input.query.time;
	if (time === undefined) return true;
	const span = resolveRange(time.range, input.now, input.clock.calendar, input.clock.offsetAt);
	if (span === undefined) throw new OracleError("RANGE_INVALID", "The date range is not valid.");
	const dim = sourceOf(input.model, row.source).dimensions[time.dimension.split(".")[1] ?? ""];
	if (dim?.kind !== "time")
		throw new OracleError("TIME_UNKNOWN", `"${time.dimension}" is not a time dimension.`);
	const instant = timeValue(dim.storage, row.data[dim.column] ?? null);
	return instant !== null && inSpan(instant, span);
}

function checkTenant(input: OracleInput): void {
	const values = principalTenant(input.principal);
	const missing = input.model.tenant.keys.find((key) => (values[key] ?? "") === "");
	if (missing !== undefined) {
		throw new OracleError("TENANT_MISSING", `The request has no value for "${missing}".`);
	}
}

/** The fact rows a query aggregates: visible, inside every lock, passing its filters and range. */
export function factRows(input: OracleInput): SourceRow[] {
	checkTenant(input);
	const filters = input.query.filters;
	if (filters !== undefined && !isBound(filters)) {
		throw new OracleError(
			"FILTER_UNBOUND",
			"Resolve viewer values and variables before asking the oracle.",
		);
	}
	const entries: Entry[] = [...(input.locks ?? []), ...(input.required ?? [])];
	const reader = readerFor(input);
	const rows = (input.data[input.query.source] ?? []).map((data) => ({
		source: input.query.source,
		data,
	}));
	return rows.filter(
		(row) =>
			visible(input, row) &&
			entries.every((entry) => passesEntry(input, row, entry)) &&
			(filters === undefined || evaluateFilter(filters, row, reader)) &&
			inRange(input, row),
	);
}
