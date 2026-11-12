import { type AccessParts, effectiveFilter } from "../query/effective";
import { evaluateFilter, type RowReader } from "./tree";

/** The rows a viewer sees: the ones that pass the filter that runs. */
export function visibleRows<Row>(
	rows: readonly Row[],
	parts: AccessParts,
	reader: RowReader<Row>,
): Row[] {
	const filter = effectiveFilter(parts);
	return rows.filter((row) => evaluateFilter(filter, row, reader));
}
