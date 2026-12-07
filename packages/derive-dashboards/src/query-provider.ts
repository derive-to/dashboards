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
	const { answer, records, other } = options;
	return {
		kind: "provider",
		answer,
		...(records === undefined ? {} : { records }),
		...(other === undefined ? {} : { other }),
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
	const { records, other } = provider;
	return {
		kind: "provider",
		...(other === undefined ? {} : { other }),
		answer: (request, context) => boundedCall(context, () => provider.answer(request, context)),
		...(records === undefined
			? {}
			: { records: (request, context) => boundedCall(context, () => records(request, context)) }),
	};
}
