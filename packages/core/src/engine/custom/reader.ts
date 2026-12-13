import { readColumns } from "../../model/storage";
import type { Reader, Reads, Store } from "../reader";
import type { Asking } from "./ask";
import { lessKept, levelOf } from "./level";
import { queryOf } from "./query";
import { customRecords } from "./records";
import type { CustomSource, ReadContext } from "./request";
import { binding } from "./seen";
import { customUnread } from "./unread";

type ReadsOf = Parameters<Store["reads"]>;

function customReads(ask: Asking, query: ReadsOf[0], span: ReadsOf[1]): Reads {
	readColumns(ask.input.model, query);
	const q = queryOf(ask, query, span);
	const less = lessKept(q);
	return {
		level: (l) => levelOf(ask, q, l),
		ranks: (index) => q.measures[index]?.ranks === true,
		windowTotals: false,
		...(less === undefined ? {} : { lessKept: less }),
	};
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
				unread: (query) => customUnread(ask, query),
			};
		},
		// A host's reads are independent requests: the engine sends those it can at once.
		concurrent: true,
	};
}
