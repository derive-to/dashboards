import { ROW_COUNT } from "@derive-to/dashboards-core/internal";
import type { Runtime } from "./execute";

/**
 * How the library reads a field's values on its own account: a filter's list, the names of a
 * field shown as another. A query needs a measure, and the one these reads count rows by is the
 * library's own count of a source's rows (`dd_rows`), never a measure of the host's: whoever may
 * read the field and its source lists its values, whatever their access to any measure. The row
 * count is in the model a drill reads (`drillModel`), names no column and answers to no member,
 * so the host is not asked about it and it is never sensitive.
 */

/** The library's own count of a source's rows, as a measure of a listing query. */
export const rowCount = (source: string): string => `${source}.${ROW_COUNT}`;

/** The same execution, reading the model that has the library's own fields. */
export function listing<X extends { rt: Runtime }>(x: X): X {
	const options = { ...x.rt.options, model: x.rt.drillModel };
	return { ...x, rt: { ...x.rt, options } };
}
