import { decimalColumns } from "../../model/storage";
import type { Level, Reader, Reads, Store } from "../reader";
import type { Asking } from "./ask";
import { levelOf, refuseNaN } from "./level";
import { queryOf } from "./query";
import { customRecords } from "./records";
import type { CustomSource, ReadContext } from "./request";
import { binding } from "./seen";

/** One query's reads: a decimal column's NaN refused before the first level, then each level. */
function customReads(ask: Asking, ...[query, span]: Parameters<Store["reads"]>): Reads {
	const q = queryOf(ask, query, span);
	const decimals = decimalColumns(ask.input.model, query);
	let checking: Promise<void> | undefined;
	const level = async (l: Level) => {
		if (decimals.length > 0) {
			checking ??= refuseNaN(ask, q, decimals);
			await checking;
		}
		return levelOf(ask, q, l);
	};
	return { level, ranks: (index) => q.measures[index]?.ranks === true, windowTotals: false };
}

/**
 * Reads through a host's own data layer: every level one grouped read, every constraint bound
 * into its filters. Totals, ranking, Other, comparisons and cuts are composed of such reads.
 */
export function customReader(source: CustomSource, context: ReadContext): Reader {
	return {
		open(input, plan) {
			const ctx = {
				principal: input.principal,
				expectedLocks: input.locks ?? [],
				expectedRequired: input.required ?? [],
			};
			const ask: Asking = { source, context, input, at: binding(input.model, plan), ctx };
			return {
				reads: (query, span) => customReads(ask, query, span),
				sources: () => [...ask.at.touched].toSorted(),
				records: (records) => customRecords(ask, records),
			};
		},
	};
}
