import { type AccessParts, effectiveFilter } from "../query/effective";
import { type BoundFilter, isBound } from "../query/filter";
import { inSpan, type Span } from "../time/range";
import { OracleError, type OracleInput, type SourceRow, sourceOf } from "./data";
import { readerFor, target, whereOf } from "./members";
import { checkStorage } from "./request";
import { periods } from "./time-axis";
import { rowInstant } from "./time-value";
import { evaluateFilter } from "./tree";
import { allowed, inTenant, readable } from "./visibility";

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

export function inRange(input: OracleInput, row: SourceRow, span: Span | undefined): boolean {
	if (span === undefined) return true;
	const instant = rowInstant(input, row);
	return instant !== null && inSpan(instant, span);
}

type Test = (row: SourceRow) => boolean;

/**
 * The fact rows a query aggregates. Each row is decided by `effectiveFilter`, the shape the Lean
 * kernel proves: tenant, policy, every lock, every required filter (and the source's where),
 * the query's filters and range, and plugin additions (none yet). A decimal operand holding NaN
 * in any of those rows refuses the query (NUMERIC_STORAGE).
 */
export function factRows(input: OracleInput, span: Span | undefined): SourceRow[] {
	const facts = scopedRows(input, span);
	checkStorage(input, facts);
	return facts;
}

/**
 * The fact rows a query reads, by the same tests, with or without its range: without it, the
 * rows whose time could not be placed in or out of the range are among them.
 */
export function scopedRows(input: OracleInput, span?: Span): SourceRow[] {
	const filters = input.query.filters;
	if (filters !== undefined && !isBound(filters)) {
		throw new OracleError("FILTER_UNBOUND", "Resolve viewer values before asking the oracle.");
	}
	const reader = readerFor(input);
	const source = input.query.source;
	const entry =
		(e: Entry): Test =>
		(row) =>
			e.on === source ? evaluateFilter(e.filter, row, reader) : passesEntry(input, row, e);
	const where = whereOf(input, source).map(
		(f): Test =>
			(row) =>
				evaluateFilter(f, row, reader),
	);
	const parts: AccessParts<Test> = {
		tenant: (row) => inTenant(input, row),
		policy: (row) => allowed(input, row),
		locks: (input.locks ?? []).map((e) => entry(e)),
		required: [...where, ...(input.required ?? []).map((e) => entry(e))],
		query: (row) =>
			(filters === undefined || evaluateFilter(filters, row, reader)) && inRange(input, row, span),
	};
	const tests = effectiveFilter(parts).all;
	const rows = (input.data[source] ?? []).map((data) => ({ source, data }));
	return rows.filter((row) => tests.every((test) => test(row)));
}

/** Checks the request like `factRows`, then says whether the principal can read no row of the fact. */
export function unreadable(input: OracleInput): boolean {
	if (readable(input, input.query.source)) return false;
	factRows(input, periods(input).span);
	return true;
}
