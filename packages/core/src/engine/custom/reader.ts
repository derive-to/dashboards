import { decimalColumns } from "../../model/storage";
import { refuseNaN } from "../nan";
import type { Level, LevelRead, Reader, Reads, Store } from "../reader";
import type { Asking } from "./ask";
import { checkNaN, lessKept, levelOf } from "./level";
import { queryOf } from "./query";
import { customRecords } from "./records";
import type { CustomSource, ReadContext } from "./request";
import { binding } from "./seen";
import { customUnread } from "./unread";

/** Whether a level reads every row the query reads: no group left out, none cut. */
const everyRow = (l: Level) => l.restrict === undefined && l.take === undefined;

/**
 * One query's reads. A decimal column's NaN in any row the query reads is refused by every
 * level: counted by the first level when it reads every row, else by a read of its own.
 */
type ReadsOf = Parameters<Store["reads"]>;

function customReads(ask: Asking, query: ReadsOf[0], span: ReadsOf[1]): Reads {
	const q = queryOf(ask, query, span);
	const decimals = decimalColumns(ask.input.model, query);
	let checking: Promise<void> | undefined;
	const level = async (l: Level): Promise<LevelRead> => {
		if (decimals.length === 0) return levelOf(ask, q, l);
		if (checking === undefined && everyRow(l)) {
			const read = levelOf(ask, q, l, decimals);
			const check = (async () => {
				refuseNaN((await read).nan);
			})();
			// Every later level awaits it; this one throws what it throws.
			check.catch(() => null);
			checking = check;
			const { nan: _nan, ...rows } = await read;
			await check;
			return rows;
		}
		checking ??= checkNaN(ask, q, decimals);
		const [, read] = await Promise.all([checking, levelOf(ask, q, l)]);
		return read;
	};
	const less = lessKept(q);
	return {
		level,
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
