import { StartError } from "@derive-to/dashboards-core";
import type {
	ProviderAnswer,
	ProviderRead,
	ProviderRecords,
	ProviderRecordsRead,
	QueryProvider,
	ReadContext,
} from "@derive-to/dashboards-core/engine";
import { boundedCall } from "./bounded";

/** What a host writes for its own query engine. */
export type QueryProviderOptions = {
	/**
	 * One query, whole: its rows in the query's order after its limit, and each level the
	 * request `wants` (totals, the whole, Other) for the period asked and, when the request has
	 * `compare`, for that period. The tenant, the viewer's row rules, every lock and every
	 * required filter are the provider's to apply: answer rows the viewer may not read and
	 * they read them.
	 */
	answer: (request: ProviderRead, context: ReadContext) => Promise<ProviderAnswer>;
	/**
	 * The rows behind an answer, a page at a time: a tile's records and a drill's items.
	 * Without it, both are refused with `RECORDS_UNAVAILABLE`.
	 */
	records?: (request: ProviderRecordsRead, context: ReadContext) => Promise<ProviderRecords>;
	/**
	 * `false` when the host cannot add up the groups the query's own limit leaves out (its groups
	 * overlap, or its measures do not add up). It is then never asked for that Other: the top
	 * groups are answered without it, and an answer with more groups than its limit says
	 * `truncated`. A group's own Other needs nothing of the host: the library asks it as plain
	 * filtered queries, so it is answered either way.
	 */
	other?: false;
	/**
	 * The most groups one of the host's reads takes, the time bucket among them, where it takes
	 * fewer than a query may give. A slice a client answers tiles from is grouped by no more.
	 */
	groups?: number;
	/**
	 * `true` when a read that is several reads merged is answered as each alone. The library then
	 * asks reads that differ only in their measures as one read, in one call, and cuts each read's
	 * own answer out of it. A merged read carries every measure of its reads once, named
	 * `m1..mn`, with no labels and no calculations; its `wants` (not its query) says which levels
	 * to answer, and `query.total` is set when `wants.totals` is. The host agrees that:
	 *
	 * - a measure's cells do not depend on which other measures the read carries;
	 * - the rows (which groups, their order, the cut at `limit` and `maxRows`, `truncated`) do
	 *   not either, for the same order; a measure's own `filter` never changes which rows there are;
	 * - `answer` (and `answerMany`) only read: a merged read that fails is followed by each of its
	 *   reads asked once alone, so a call may be made again.
	 *
	 * `checkProvider` (`derive-dashboards/core/conformance`) checks this on the host's own data.
	 * A connection given as a function must return an equivalent provider each time it is called
	 * in one request: the reads of a request queue by the connection's name, and one call sends
	 * them through whichever of its providers asked first.
	 */
	combines?: boolean;
	/**
	 * Several reads in one call: DataLoader's batch contract. The answers in the reads' order, one
	 * each: a read's answer, or an `Error` that fails that read alone. A promise that rejects, a
	 * throw or a list of another length fails the call: each of its reads is then asked once alone
	 * through `answer`, so `answerMany` must only read. Reads are queued `query.batchWaitMs`
	 * (default 10 ms) before they are sent; set `query.concurrency` up to 50 so every tile of a
	 * request is reading at once.
	 */
	answerMany?: (
		reads: readonly ProviderRead[],
		context: ReadContext,
	) => Promise<readonly (ProviderAnswer | Error)[]>;
};

/**
 * A connection that is the host's own query engine: a product that already answers its
 * analytics queries, with measures no column describes. The library asks it one query at a
 * time, in the model's member ids, and still does dashboards, editing, caching, the UI,
 * agents, formulas and filling empty buckets. The model still names every measure and
 * dimension of the source; a provider reads them by id and ignores their columns.
 *
 * A query's parameters (`ParamDefs`) reach only a provider: it reads them in `query`. A
 * dimension's own Other is asked as plain queries: its values ranked alone, the query kept to
 * the top ones, and the rest as one more query with a `not` filter on them. A provider that
 * cannot filter so refuses with `PROVIDER_UNSUPPORTED`, and the dimension is answered with
 * every value.
 */
export function queryProvider(options: QueryProviderOptions): QueryProvider {
	const { answer, records, other, groups, combines, answerMany } = options;
	// A read groups by the time bucket and at least one field: fewer is no group limit at all.
	if (groups !== undefined && !(Number.isInteger(groups) && groups >= 2))
		throw new StartError("OPTIONS_INVALID", [
			{ path: ["groups"], message: "`groups` is a whole number, 2 or more." },
		]);
	return {
		kind: "provider",
		answer,
		...(records === undefined ? {} : { records }),
		...(other === undefined ? {} : { other }),
		...(groups === undefined ? {} : { groups }),
		...(combines === undefined ? {} : { combines }),
		...(answerMany === undefined ? {} : { answerMany }),
	};
}

/** Whether a value is a query provider. */
export function isQueryProvider(handle: unknown): handle is QueryProvider {
	return (
		typeof handle === "object" &&
		handle !== null &&
		"kind" in handle &&
		handle.kind === "provider" &&
		"answer" in handle &&
		typeof handle.answer === "function"
	);
}

/** A provider whose call starts inside the deadline and ends at it or on abort. */
export function boundedProvider(provider: QueryProvider): QueryProvider {
	const { records, other, combines, answerMany } = provider;
	return {
		kind: "provider",
		...(other === undefined ? {} : { other }),
		...(combines === undefined ? {} : { combines }),
		...(answerMany === undefined
			? {}
			: {
					answerMany: (reads, context) => boundedCall(context, () => answerMany(reads, context)),
				}),
		answer: (request, context) => boundedCall(context, () => provider.answer(request, context)),
		...(records === undefined
			? {}
			: { records: (request, context) => boundedCall(context, () => records(request, context)) }),
	};
}
